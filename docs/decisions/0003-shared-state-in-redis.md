# 0003 — Shared state in Redis

## Choice

Upstash Redis is accessed over its REST API with plain `fetch`. No Redis client
dependency is added: REST works from serverless runtimes where TCP is awkward.
The composition root is the only place that constructs Redis classes; when no
Redis credentials are present it constructs none and makes no network calls.

## Privacy

Submitted URLs, hashes, file names and raw IPs never appear in a Redis key.
Logical keys are SHA-256 hashed. Per-IP keys are HMAC-SHA-256 of the address,
keyed with the Redis token and truncated to 32 hex characters. The shared
VirusTotal budget and cooldown keys are fixed `cs:v1:budget:<sha256hex>` names
with no env segment: they protect one upstream key across all deployments.

## Resilience

A single injected-clock circuit breaker is shared by the cache, the limiters and
the cooldown store. Redis errors fall back to the in-memory implementations;
one safe log line is emitted when the breaker opens and another when it closes.
Fallback state is per instance, which is the old best-effort behaviour.

## Consequences

- Sliding-window entries are scored with each instance's clock; small clock skew
  is possible.
- Concurrent identical work on two instances is not coalesced across instances,
  so duplicate upstream calls can happen. The shared budget bounds them.
- A Redis outage silently degrades to per-instance rate limits and caches.
- Upstash's own command quota can be exhausted; the fallback then takes over.
- Cache records and temporary working records expire within
  `MAX_RETENTION_SECONDS`, the maximum of all TTL constants.
