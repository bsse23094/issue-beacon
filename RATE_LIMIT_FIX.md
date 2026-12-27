# GitHub API rate limits

An HTTP 403 or 429 can reflect rate limiting or another access problem. Check the response headers and status before concluding that the quota is exhausted.

## Local setup

The default GitHub API client supports unauthenticated public requests. Angular's development configuration replaces environment.ts with environment.local.ts, which is ignored by Git.

For a fresh checkout:

```powershell
Copy-Item src/environments/environment.template.ts src/environments/environment.local.ts
npm ci
npm start
```

Do not overwrite an existing local configuration. Leave githubToken empty.

## Responding to limits

- Reduce duplicate queries by using cached results and narrower searches.
- When a rate limit is reached, respect Retry-After or the API reset time before trying again. Do not immediately retry in a loop.
- See [GitHub REST API rate limits](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) for current limits and guidance.

## Credential safety

The environment fields are embedded in frontend JavaScript. Never put a real token in tracked environment.ts, environment.prod.ts, a frontend build, or browser-delivered code, even if the original source file is ignored. The current app sends requests directly from the browser. For a hosted app that needs authenticated requests, use a trusted server-side design with minimal permissions, caching and request limits.

If a credential was ever committed or included in a public build, revoke it in GitHub. Removing it from the latest source alone is not sufficient.
