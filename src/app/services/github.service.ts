import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams, HttpResponse } from '@angular/common/http';
import { Observable, Subscription, defer, from, of, throwError } from 'rxjs';
import { catchError, map, switchMap, tap } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { Issue, IssueComment } from '../models';
import { CachedIssuePage, DbService, PaginationLinks } from './db.service';
import { GithubRateLimit, GithubRateLimitError } from './github-rate-limit';

export type { PaginationLinks } from './db.service';
export interface IssuePageResult {
  issues: Issue[];
  links: PaginationLinks;
  source: 'network' | 'cache';
  cachedAt: number;
  stale: boolean;
  retryAt?: number;
  fallback?: boolean;
}

@Injectable({ providedIn: 'root' })
export class GithubService {
  private readonly baseUrl = environment.githubApiBase;
  private readonly rateLimit = new GithubRateLimit();
  private readonly queue: Array<() => void> = [];
  private active = false;

  constructor(private http: HttpClient, private db: DbService) {}

  // One in-flight request at a time. Check the cooldown as each queued
  // request starts, not when a component constructs its observable.
  // Unsubscribing cancels queued or active work; nothing retries automatically.
  private request<T>(create: () => Observable<HttpResponse<T>>): Observable<HttpResponse<T>> {
    return new Observable(observer => {
      let inner: Subscription | undefined;
      let started = false;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (started) {
          this.active = false;
          this.pump();
        } else {
          const index = this.queue.indexOf(run);
          if (index >= 0) this.queue.splice(index, 1);
        }
      };
      const run = () => {
        started = true;
        const until = this.rateLimit.remainingUntil();
        if (until !== null) {
          observer.error(new GithubRateLimitError(until));
          finish();
          return;
        }
        try {
          inner = create().subscribe({
            next: response => {
              this.rateLimit.observeSuccess(response.headers);
              observer.next(response);
            },
            error: error => {
              observer.error(this.rateLimit.observeError(error));
              finish();
            },
            complete: () => {
              observer.complete();
              finish();
            }
          });
        } catch (error) {
          observer.error(error);
          finish();
        }
      };
      this.queue.push(run);
      this.pump();
      return () => { inner?.unsubscribe(); finish(); };
    });
  }

  private pump() {
    if (this.active || !this.queue.length) return;
    this.active = true;
    this.queue.shift()!();
  }

  private get<T>(url: string, params?: HttpParams): Observable<T> {
    return this.request(() => this.http.get<T>(url, { params, observe: 'response' }))
      .pipe(map(response => response.body as T));
  }

  private repoUrl(owner: string, repo: string): string {
    return `${this.baseUrl}/repos/${encodeURIComponent(owner.trim())}/${encodeURIComponent(repo.trim())}`;
  }

  /** Page-specific cache includes exact filters, sort, page size and pagination links. */
  getIssues(
    owner: string,
    repo: string,
    options: {
      state?: 'open' | 'closed' | 'all';
      labels?: string;
      sort?: 'created' | 'updated' | 'comments';
      direction?: 'asc' | 'desc';
      page?: number;
      per_page?: number;
    } = {}
  ): Observable<IssuePageResult> {
    let params = new HttpParams()
      .set('state', options.state ?? 'open')
      .set('sort', options.sort ?? 'created')
      .set('direction', options.direction ?? 'desc')
      .set('page', options.page ?? 1)
      .set('per_page', options.per_page ?? 30);
    if (options.labels?.trim()) params = params.set('labels', options.labels.trim());
    const url = `${this.repoUrl(owner, repo)}/issues`;
    const key = `${owner.trim().toLowerCase()}/${repo.trim().toLowerCase()}?${params.toString()}`;
    return defer(() => from(this.db.getCachedIssuePage(key).catch(() => null))).pipe(
      switchMap(cached => {
        if (cached && Date.now() - cached.cachedAt < this.db.freshDuration) {
          return of(this.cachedResult(cached));
        }
        return this.request(() => this.http.get<Issue[]>(url, {
          params, observe: 'response', headers: { Accept: 'application/vnd.github+json' }
        })).pipe(
          switchMap(response => {
            const page: CachedIssuePage = {
              key,
              issues: response.body ?? [],
              links: this.parseLinkHeader(response.headers.get('Link')),
              cachedAt: Date.now()
            };
            // Cache empty successful pages too. A failed cache write must not
            // prevent displaying a genuine network response.
            return from(this.db.cacheIssuePage(page).catch(() => {})).pipe(
              map(() => ({
                issues: page.issues, links: page.links, cachedAt: page.cachedAt,
                source: 'network' as const, stale: false, retryAt: this.rateLimit.remainingUntil() ?? undefined
              }))
            );
          }),
          catchError(error => {
            if (cached && (error instanceof GithubRateLimitError ||
              (error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500)))) {
              return of(this.cachedResult(cached, true));
            }
            return throwError(() => error);
          })
        );
      })
    );
  }

  private cachedResult(page: CachedIssuePage, fallback = false): IssuePageResult {
    return {
      issues: page.issues, links: page.links, cachedAt: page.cachedAt,
      source: 'cache', stale: Date.now() - page.cachedAt >= this.db.freshDuration,
      fallback, retryAt: this.rateLimit.remainingUntil() ?? undefined
    };
  }

  getIssue(owner: string, repo: string, issueNumber: number): Observable<Issue> {
    return this.get<Issue>(`${this.repoUrl(owner, repo)}/issues/${issueNumber}`).pipe(
      tap(issue => { this.db.cacheIssue(owner, repo, issue).catch(() => {}); })
    );
  }

  getIssueComments(owner: string, repo: string, issueNumber: number): Observable<IssueComment[]> {
    return this.get<IssueComment[]>(`${this.repoUrl(owner, repo)}/issues/${issueNumber}/comments`);
  }

  /** Optional GitHub markdown endpoint; the current UI renders locally. */
  renderMarkdown(text: string): Observable<string> {
    return this.request(() => this.http.post(`${this.baseUrl}/markdown`, { text, mode: 'gfm' },
      { responseType: 'text', observe: 'response' })).pipe(
      map(response => response.body ?? text),
      catchError(() => of(text))
    );
  }

  private parseLinkHeader(linkHeader: string | null): PaginationLinks {
    const links: PaginationLinks = {};
    if (!linkHeader) return links;
    for (const part of linkHeader.split(',')) {
      const match = part.match(/<([^>]+)>\s*;\s*rel="(first|prev|next|last)"/);
      if (match) links[match[2] as keyof PaginationLinks] = match[1];
    }
    return links;
  }

  getCommits(owner: string, repo: string, options: {
    sha?: string; path?: string; author?: string; since?: string; until?: string; per_page?: number; page?: number;
  } = {}): Observable<any[]> {
    let params = new HttpParams();
    for (const [key, value] of Object.entries(options)) {
      if (value !== undefined) params = params.set(key, String(value));
    }
    return this.get<any[]>(`${this.repoUrl(owner, repo)}/commits`, params);
  }

  getRepoStats(owner: string, repo: string): Observable<any> {
    return this.get<any>(this.repoUrl(owner, repo));
  }

  getRepoLanguages(owner: string, repo: string): Observable<any> {
    return this.get<any>(`${this.repoUrl(owner, repo)}/languages`);
  }

  getContributors(owner: string, repo: string): Observable<any[]> {
    return this.get<any[]>(`${this.repoUrl(owner, repo)}/contributors`, new HttpParams().set('per_page', '100'));
  }

  getUser(username: string): Observable<any> {
    return this.get<any>(`${this.baseUrl}/users/${encodeURIComponent(username.trim())}`);
  }

  getUserRepos(username: string, page = 1, per_page = 100): Observable<any[]> {
    return this.get<any[]>(`${this.baseUrl}/users/${encodeURIComponent(username.trim())}/repos`,
      new HttpParams().set('per_page', per_page).set('page', page).set('sort', 'updated'));
  }

  getUserEvents(username: string, per_page = 100): Observable<any[]> {
    return this.get<any[]>(`${this.baseUrl}/users/${encodeURIComponent(username.trim())}/events`,
      new HttpParams().set('per_page', Math.min(per_page, 100)));
  }
}
