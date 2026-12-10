# Contributing

Clearscan is a personal project. Contributions are welcome; please open an issue to discuss a change before submitting a pull request. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## Local setup

Use Node 22 (`.nvmrc`; `package.json` also permits Node 24). Run `npm ci`, copy `.env.example` to `.env.local`, and set `VT_API_KEY` to use scanning routes. `SITE_URL` is optional locally. A complete `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` pair is optional for shared Redis; `KV_REST_API_URL` and `KV_REST_API_TOKEN` are accepted fallback names. Without Redis, local development uses per-instance state. Production outbound scans require shared Redis to verify the global quota.

`TRUST_PROXY` defaults to `false` and accepts only `true` or `false`. Use `true` only when requests reach the app through Vercel's trusted edge, which overwrites `X-Forwarded-For`. Local development normally leaves it `false`, so clients without a direct socket address share one anonymous per-route bucket.

## Checks

```sh
npm run dev
npm run typecheck
npm run lint
npm run format:check
npm test
npm run test:coverage
npm run build
npx playwright install chromium
npm run test:e2e
```

Playwright runs against a production build by default and mocks API responses. Run the opt-in Redis integration suite with `npm run test:redis` only when a test Redis instance is configured. No test may make a real network call to VirusTotal.

## Commits and pull requests

Recent commits use short imperative summaries such as `Enforce shared VirusTotal quota and improve scan reliability`, alongside earlier phase-prefixed summaries such as `Phase 7C: deployment readiness`. Follow that descriptive pattern without treating either form as a mandatory convention. Include the checks you ran and any known limitations in the pull request.

New GitHub Actions must use a full commit SHA with a version comment on the same line and declare only the permissions they need.

The repository normalizes text files to LF; contributors on Windows should not disable this setting.
