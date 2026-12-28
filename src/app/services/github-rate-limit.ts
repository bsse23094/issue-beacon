import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';

export class GithubRateLimitError extends Error {
  constructor(readonly retryAt: number, readonly status = 429) {
    super(`GitHub API rate limit reached. Retry after ${new Date(retryAt).toLocaleString()}.`);
    this.name = 'GithubRateLimitError';
  }
}

export function githubErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof GithubRateLimitError) return error.message;
  if (error instanceof HttpErrorResponse) {
    if (error.status === 0) return 'Network error. Check your connection and try again.';
    if (error.status === 401 || error.status === 403) return 'GitHub denied access to this resource. Only public data is available.';
    if (error.status === 404) return 'GitHub resource not found. Check the repository or user name.';
  }
  return fallback;
}

function resetAt(headers: HttpHeaders, now: number): number | null {
  const raw = headers.get('x-ratelimit-reset');
  if (!raw || !/^\d+$/.test(raw.trim())) return null;
  const at = Number(raw) * 1000;
  return Number.isFinite(at) && at > now && at <= 8640000000000000 ? at : null;
}

function retryAt(headers: HttpHeaders, now: number): number | null {
  const raw = headers.get('retry-after');
  if (!raw) return null;
  const at = /^\d+$/.test(raw.trim()) ? now + Number(raw) * 1000 : Date.parse(raw);
  return Number.isFinite(at) && at >= now && at <= 8640000000000000 ? at : null;
}

/** Shared cooldown for public REST requests, persisted across this browser's reloads. */
export class GithubRateLimit {
  private readonly key = 'issuebeacon_github_retry_until';
  private until = 0;
  private consecutiveLimits = 0;

  remainingUntil(now = Date.now()): number | null {
    try {
      const stored = Number(localStorage.getItem(this.key));
      if (Number.isFinite(stored) && stored <= 8640000000000000) {
        this.until = Math.max(this.until, stored);
      }
    } catch { /* Storage may be disabled; retain in-memory cooldown. */ }
    return this.until > now ? this.until : null;
  }

  private pause(until: number, now: number) {
    this.until = Math.max(this.remainingUntil(now) || 0, until);
    try { localStorage.setItem(this.key, String(this.until)); } catch { /* optional persistence */ }
  }

  observeSuccess(headers: HttpHeaders, now = Date.now()) {
    this.consecutiveLimits = 0;
    if (headers.get('x-ratelimit-remaining') === '0') {
      const reset = resetAt(headers, now);
      const retry = retryAt(headers, now);
      this.pause(Math.max(reset || 0, retry || 0, reset || retry ? now + 1000 : now + 60_000), now);
    }
  }

  observeError(error: unknown, now = Date.now()): unknown {
    if (!(error instanceof HttpErrorResponse) || (error.status !== 403 && error.status !== 429)) return error;
    const headers = error.headers;
    const primary = headers.get('x-ratelimit-remaining') === '0';
    const retry = retryAt(headers, now);
    const message = typeof error.error?.message === 'string' ? error.error.message : '';
    if (error.status !== 429 && !primary && !retry && !/rate[ -]limit|secondary rate|abuse detection/i.test(message)) {
      return error; // A plain 403 is not evidence of exhausted quota.
    }
    this.consecutiveLimits++;
    const reset = primary ? resetAt(headers, now) : null;
    const fallback = now + 60_000 * 2 ** Math.min(this.consecutiveLimits - 1, 4);
    this.pause(Math.max(retry || 0, reset || 0, retry || reset ? now + 1000 : fallback), now);
    return new GithubRateLimitError(this.until, error.status);
  }
}
