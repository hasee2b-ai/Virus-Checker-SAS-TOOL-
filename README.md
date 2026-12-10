# Clearscan

Clearscan is an **unofficial interface to VirusTotal's public v3 API**. It is not affiliated with VirusTotal. It checks a URL, a file hash or a file and shows the report's verdict, engine tally and details.

## How it works

1. Your browser sends every request only to this site's `/api` routes; the VirusTotal key stays on the server.
2. A URL submission is validated, rate-limited, sent to VirusTotal and polled until the analysis completes.
3. A hash is checked directly against VirusTotal; no file is uploaded.
4. For a file, your browser hashes it in chunks locally; only known hashes skip the upload.
5. For an unknown file up to 4 MB, you must explicitly confirm before the bytes pass through our server to VirusTotal.
6. Reports and temporary working records are cached briefly under hashed keys; uploaded bytes are never stored or logged.
7. Rate limits, caches and the upstream cooldown can be shared through Upstash Redis, with memory caching fallback. Outbound work fails closed if the shared production budget cannot be verified.
8. The verdict is our own summary of the report; a clean result is not a guarantee of safety.
9. No cookies, analytics, third-party scripts or ads are loaded.

## Architecture

`src/app` (thin routes and metadata) → `src/server/services` (use cases) → `src/server/clients` (VirusTotal HTTP) and `src/server/cache|rate-limit|cooldown|redis|config` (interfaces and implementations). `src/components` and `src/features/scan` are the UI; `src/lib` holds pure helpers; `src/types` holds shared contracts. The composition root is `src/server/container.ts`. Decisions: [0001 uploads](docs/decisions/0001-file-upload-via-backend.md), [0002 headers and CSP](docs/decisions/0002-security-headers-and-csp.md), [0003 shared state](docs/decisions/0003-shared-state-in-redis.md).

## Local setup

Use Node **22 or 24** (see `.nvmrc`), then `npm ci`. Copy `.env.example` to `.env.local`: `VT_API_KEY` is required; `SITE_URL`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` (or the `KV_REST_API_*` fallbacks) are optional. Never commit `.env.local`.

## Commands

`npm run dev`, `npm run build`, `npm run start`, `npm run typecheck`, `npm run lint`, `npm run format`, `npm run format:check`, `npm test`, `npm run test:coverage`, `npm run test:redis` (opt-in real Redis check), `npx playwright test` (after installing Chromium).

## Testing strategy

Pure domain logic has unit tests; implementations of `CacheStore`, `RateLimiter`, `CooldownStore` and `ScanProvider` pass shared contract tests, seeded fuzz properties stress parsers and limiters, and Playwright covers the production build with every API call mocked. Coverage thresholds are enforced globally and for server/lib code. The real Redis suite is opt-in and fails fast without credentials; no real VirusTotal call is ever made in tests.

## Deployment

On Vercel set `VT_API_KEY`, and set `SITE_URL` **before the first build** (static canonical/robots/OG values are build-time). Required for outbound production scans: Redis via `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`, or `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Enter values **without quotes** in the dashboard, put secrets in the **Sensitive** toggle and scope them to the **Production** environment; use Node 22 or 24. Hobby function limits apply; uploads are capped at 4 MB and hashing at 1 GB. The free VirusTotal key has a shared global budget (about 3 requests/minute and 450/day), so scans can be busy.

Post-deployment checklist: confirm `SITE_URL`, then **redeploy** because it is baked in at build time; make the function region match the Redis region; run `npm run smoke:live -- <url>`; confirm the log line `storage: redis` in the Vercel logs; check that the Upstash Data Browser shows hashed keys; run Lighthouse on the live URL. If the Redis database is ever removed from production, the privacy page changes automatically at the next build; redeploy after changing environment variables.

## Security

The VirusTotal key and Redis token are server-only; responses carry security headers and a production CSP; a secrets guard checks working files. To report a vulnerability: **contact not configured yet — placeholder**. License: **not yet specified**.

Owner action: confirm revocation of the previously reported historical credential (redacted). Do not retrieve or test that value or rewrite published history.
