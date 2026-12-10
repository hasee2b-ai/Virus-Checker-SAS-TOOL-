# Changelog

Notable changes are recorded here in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). The project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- Repository governance and contribution documentation.

## [0.1.0] - 2026-12-10

Development reflected in the git history spans 2026-11-27 through 2026-12-10.

### Added

- VirusTotal URL, hash, and consent-based file scanning with browser-side hashing and report views.
- Legal pages, metadata, accessibility improvements, security headers, and a production CSP.
- Unit, contract, fuzz, and Playwright tests, coverage checks, CI, and deployment documentation.
- Optional Redis-backed shared cache, rate limits, cooldown, and an opt-in Redis integration suite.

### Changed

- Shared global outbound quota enforcement, request coalescing, scan waiting behavior, and report validation were improved.
- Privacy copy was aligned with the Redis and in-memory storage behavior.

### Security

- Server-only secret handling and a secret-leak guard were added.
