# GitHub API rate limits

An HTTP 403 or 429 can reflect rate limiting or another access problem. Check the response headers and status before concluding that the quota is exhausted.

## Local setup

The default GitHub API client supports unauthenticated public requests. Fresh checkouts use tracked public configuration. The legacy ignored environment.local.ts is not loaded or overwritten.

For a fresh checkout:

```powershell
npm ci
npm start
```

No token or generated local config is needed.

## Responding to limits

- Successful issue pages (including empty results and pagination) are cached per exact repository, state, labels, sort, direction and page. Five-minute fresh results avoid another API request; matching pages at most 24 hours old can be shown with a stale-data notice after a throttle, network or server error. Forbidden and not-found are not hidden behind cache.
- The client serializes requests and persists a local cooldown after a rate-limit response or a successful response with zero remaining quota. It respects Retry-After and the primary reset time; recognized headerless secondary limits use a minimum one-minute backoff, increasing after consecutive failures. Requests never retry automatically. This is browser-local protection, not a guarantee about GitHub’s shared IP quota.
- See [GitHub REST API rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) for current limits and guidance.

## Credential safety

The environment fields are embedded in frontend JavaScript. Never put a real token in tracked environment.ts, environment.prod.ts, a frontend build, or browser-delivered code, even if the original source file is ignored. The current app sends requests directly from the browser. For a hosted app that needs authenticated requests, use a trusted server-side design with minimal permissions, caching and request limits.

If a credential was ever committed or included in a public build, revoke it in GitHub. Removing it from the latest source alone is not sufficient.
