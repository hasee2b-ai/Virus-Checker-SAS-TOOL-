# Clearscan

A minimal, privacy-conscious file and URL scanner powered by the VirusTotal v3 API.
Not affiliated with VirusTotal.

## Local setup

1. `npm install`
2. Copy `.env.example` to `.env.local` and set `VT_API_KEY` to your own free VirusTotal API key.
3. `npm run dev` — the app is served at http://localhost:3000.

`.env.local` is gitignored. The key is read only by server code; it is never sent to the browser.

## Checks

- `npm run typecheck` — TypeScript strict mode
- `npm run lint` — ESLint
- `npm test` — Vitest unit/integration tests
- `npm run build` — production build
- `npm run test:e2e` — Playwright smoke test (after `npx playwright install chromium`)

## Architecture

```
src/app                 routes, layouts, metadata (thin)
src/components          presentational UI
src/features/scan       scan state, hooks, client logic
src/server/services     use cases
src/server/clients      the only code that knows VirusTotal's HTTP API
src/server/cache        CacheStore interface + implementations
src/server/rate-limit    RateLimiter interface + implementations
src/server/config        validated, server-only env access
src/lib                  pure helpers
src/types                shared domain types and DTOs
tests                    unit, integration and e2e tests
```

Status: Phase 1 (scaffold and architecture) complete.
