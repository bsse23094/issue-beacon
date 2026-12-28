import { fakeAsync, flushMicrotasks, TestBed, tick } from '@angular/core/testing';
import { provideHttpClient, HttpErrorResponse } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { GithubService, IssuePageResult } from './github.service';
import { CachedIssuePage, DbService } from './db.service';
import { GithubRateLimitError } from './github-rate-limit';
import { Issue } from '../models';

describe('GithubService public API reliability', () => {
  let service: GithubService;
  let http: HttpTestingController;
  let pages: Map<string, CachedIssuePage>;
  let db: jasmine.SpyObj<DbService>;
  const base = 'https://api.github.com/repos/example/project';
  const cooldown = 'issuebeacon_github_retry_until';
  const issue = (number: number) => ({ id: number, number, title: `Issue ${number}` }) as Issue;

  const requestPage = (page = 1, state = 'open', labels = '') => http.expectOne(r =>
    r.url === base + '/issues' && r.params.get('page') === String(page) &&
    r.params.get('state') === state && (r.params.get('labels') ?? '') === labels);

  beforeEach(() => {
    localStorage.removeItem(cooldown);
    pages = new Map();
    db = jasmine.createSpyObj<DbService>('DbService', ['getCachedIssuePage', 'cacheIssuePage', 'cacheIssue'],
      { freshDuration: 300000, staleDuration: 86400000 });
    db.getCachedIssuePage.and.callFake(key => Promise.resolve(pages.get(key) ?? null));
    db.cacheIssuePage.and.callFake(page => { pages.set(page.key, page); return Promise.resolve(); });
    db.cacheIssue.and.resolveTo();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: DbService, useValue: db }]
    });
    service = TestBed.inject(GithubService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.removeItem(cooldown);
  });

  it('uses no browser credential, caches exact page and links, and separates queries', fakeAsync(() => {
    let result: IssuePageResult | undefined;
    const next = 'https://api.github.com/repos/example/project/issues?page=2';
    service.getIssues('example', 'project').subscribe(r => result = r);
    flushMicrotasks();
    const first = requestPage();
    expect(first.request.headers.has('Authorization')).toBeFalse();
    first.flush([issue(1)], { headers: { Link: `<${next}>; rel="next"` } });
    flushMicrotasks();
    expect(result?.source).toBe('network');
    expect(result?.links.next).toBe(next);
    service.getIssues('EXAMPLE', 'PROJECT').subscribe(r => result = r);
    flushMicrotasks();
    expect(result?.source).toBe('cache');
    expect(result?.issues[0].number).toBe(1);
    expect(result?.links.next).toBe(next);
    http.expectNone(r => r.url.endsWith('/issues'));
    service.getIssues('example', 'project', { page: 2 }).subscribe(r => result = r);
    flushMicrotasks();
    requestPage(2).flush([issue(2)]);
    flushMicrotasks();
    expect(result?.issues[0].number).toBe(2);
    service.getIssues('example', 'project', { state: 'closed', labels: 'bug' }).subscribe(r => result = r);
    flushMicrotasks();
    requestPage(1, 'closed', 'bug').flush([]);
    flushMicrotasks();
    expect(result?.issues).toEqual([]);
    service.getIssues('example', 'project', { state: 'closed', labels: 'bug' }).subscribe(r => result = r);
    flushMicrotasks();
    expect(result?.source).toBe('cache');
    expect(result?.issues).toEqual([]);
    http.expectNone(r => r.url.endsWith('/issues'));
  }));

  it('returns stale exact data on transient failure, never unrelated data or access denial', fakeAsync(() => {
    let result: IssuePageResult | undefined;
    let error: any;
    service.getIssues('example', 'project').subscribe(r => result = r);
    flushMicrotasks();
    requestPage().flush([issue(42)]);
    flushMicrotasks();
    tick(300001);
    service.getIssues('example', 'project').subscribe(r => result = r);
    flushMicrotasks();
    requestPage().flush({ message: 'Server unavailable' }, { status: 503, statusText: 'Unavailable' });
    flushMicrotasks();
    expect(result?.source).toBe('cache');
    expect(result?.stale).toBeTrue();
    expect(result?.fallback).toBeTrue();
    expect(result?.issues[0].number).toBe(42);
    service.getIssues('example', 'project', { labels: 'unseen' }).subscribe({ error: e => error = e });
    flushMicrotasks();
    requestPage(1, 'open', 'unseen').flush({ message: 'Server unavailable' }, { status: 503, statusText: 'Unavailable' });
    expect(error.status).toBe(503);
    for (const status of [403, 404]) {
      service.getIssues('example', 'project').subscribe({ error: e => error = e });
      flushMicrotasks();
      requestPage().flush({ message: 'Denied' }, { status, statusText: 'Denied' });
      expect(error instanceof HttpErrorResponse).toBeTrue();
      expect(error.status).toBe(status);
    }
  }));

  it('honors primary reset across endpoints and permits explicit retry after expiry', fakeAsync(() => {
    let error: any;
    const reset = Math.ceil(Date.now() / 1000) + 120;
    service.getIssues('example', 'project').subscribe({ error: e => error = e });
    flushMicrotasks();
    requestPage().flush({ message: 'API rate limit exceeded' }, {
      status: 403, statusText: 'Forbidden',
      headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(reset) }
    });
    expect(error instanceof GithubRateLimitError).toBeTrue();
    expect(error.retryAt).toBe(reset * 1000);
    expect(Number(localStorage.getItem(cooldown))).toBe(reset * 1000);
    service.getRepoStats('example', 'project').subscribe({ error: e => error = e });
    http.expectNone(base);
    expect(error instanceof GithubRateLimitError).toBeTrue();
    tick(reset * 1000 - Date.now() + 1);
    service.getRepoStats('example', 'project').subscribe();
    http.expectOne(base).flush({});
  }));

  it('serializes requests, blocks queued work after Retry-After, and does not auto-retry', fakeAsync(() => {
    let error: any;
    let cancelled = false;
    const start = Date.now();
    service.getRepoStats('example', 'project').subscribe({ error: e => error = e });
    const first = http.expectOne(base);
    const queued = service.getRepoLanguages('example', 'project').subscribe({ next: () => cancelled = true });
    service.getContributors('example', 'project').subscribe({ error: e => error = e });
    http.expectNone(base + '/languages');
    queued.unsubscribe();
    first.flush({ message: 'Secondary rate limit' }, {
      status: 429, statusText: 'Too Many Requests', headers: { 'Retry-After': '90' }
    });
    expect(error.retryAt).toBe(start + 90000);
    expect(cancelled).toBeFalse();
    http.expectNone(r => r.url.startsWith(base));
    tick(90001);
    http.expectNone(r => r.url.startsWith(base));
    service.getRepoLanguages('example', 'project').subscribe();
    http.expectOne(base + '/languages').flush({});
  }));

  it('stops after successful response exhausts quota; stale exact cache remains available', fakeAsync(() => {
    let result: IssuePageResult | undefined;
    let error: any;
    service.getIssues('example', 'project').subscribe(r => result = r);
    flushMicrotasks();
    requestPage().flush([issue(1)]);
    flushMicrotasks();
    tick(300001);
    const reset = Math.ceil(Date.now()/1000) + 120;
    service.getRepoStats('example', 'project').subscribe();
    http.expectOne(base).flush({}, { headers: { 'X-RateLimit-Remaining': '0', 'X-RateLimit-Reset': String(reset) } });
    service.getIssues('example', 'project').subscribe(r => result = r);
    flushMicrotasks();
    expect(result?.stale).toBeTrue();
    expect(result?.retryAt).toBe(reset * 1000);
    service.getIssues('example', 'project', { page: 2 }).subscribe({ error: e => error = e });
    flushMicrotasks();
    expect(error instanceof GithubRateLimitError).toBeTrue();
    http.expectNone(r => r.url.startsWith(base));
  }));

  it('allows public browsing when cache storage is unavailable', fakeAsync(() => {
    db.getCachedIssuePage.and.rejectWith(new Error('storage unavailable'));
    db.cacheIssuePage.and.rejectWith(new Error('quota exceeded'));
    let result: IssuePageResult | undefined;
    service.getIssues('example', 'project').subscribe(r => result = r);
    flushMicrotasks();
    requestPage().flush([issue(17)]);
    flushMicrotasks();
    expect(result?.issues[0].number).toBe(17);
    expect(result?.source).toBe('network');
  }));

  it('uses a conservative secondary backoff without usable headers', fakeAsync(() => {
    let error: any;
    for (const seconds of [60, 120]) {
      const start = Date.now();
      service.getRepoStats('example', 'project').subscribe({ error: e => error = e });
      http.expectOne(base).flush({ message: 'Secondary rate limit' }, { status: 403, statusText: 'Forbidden' });
      expect(error.retryAt).toBe(start + seconds * 1000);
      tick(seconds * 1000 + 1);
    }
  }));
});
