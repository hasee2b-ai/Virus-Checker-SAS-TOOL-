# 0002 — Security headers and CSP

## Policy

Every response carries X-Content-Type-Options, Referrer-Policy, Permissions-Policy,
Cross-Origin-Opener-Policy and X-Frame-Options. Production responses additionally
carry a strict Content-Security-Policy. Vercel sets HSTS for us, so we do not.

## Why 'unsafe-inline'

Our pages are statically rendered. A per-request nonce would force every page to be
dynamic, and a hash-based allow-list would have to be regenerated for every inline
Next.js payload. The site renders no user-controlled HTML: React escapes output and
the JSON-LD block escapes every `<` as `\u003c`. We therefore accept 'unsafe-inline'
for scripts and styles rather than sacrifice static rendering.

## Development

No CSP is sent in development. React dev tooling needs eval and HMR needs
websockets, both of which the production policy forbids.

## Alternatives to revisit

- Nonce-based CSP with dynamic rendering, if the site starts accepting user HTML.
- Hash-based CSP, if the build can emit stable hashes for inline scripts.
- Tightening script-src by removing 'unsafe-inline' once Next.js supports it for
  our static pages without inline runtime payloads.

Revisit when the rendering model or user-generated content changes.
