import { createClientIdentityDeriver, getClientIp } from '@/server/client-ip';
import type { IpLimiters } from '@/server/container';
import {
  AuthenticationError,
  FileTooLargeError,
  InvalidInputError,
  MalformedResponseError,
  NotFoundError,
  QuotaExceededError,
  RateLimitedError,
  ScanProviderError,
  ServerNotConfiguredError,
  UpstreamError,
} from '@/server/errors';
import { logApiFailure } from '@/server/logging';

type Limiter = IpLimiters['submit'];
const defaultClientIdentity = createClientIdentityDeriver();

export function noStoreJson(
  body: unknown,
  status = 200,
  headers: Readonly<Record<string, string>> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    },
  });
}

export function badRequest(message = 'The request is invalid.'): Response {
  return noStoreJson({ error: { code: 'invalid_input', message } }, 400);
}

/** Maps typed domain errors to safe HTTP responses; no upstream text is forwarded. */
export function toErrorResponse(error: unknown, route: string): Response {
  logApiFailure({ route, error });

  if (error instanceof ServerNotConfiguredError || error instanceof AuthenticationError) {
    return noStoreJson(
      { error: { code: 'service_unavailable', message: 'Scanning is temporarily unavailable.' } },
      503,
    );
  }
  if (error instanceof InvalidInputError) {
    return badRequest();
  }
  if (error instanceof FileTooLargeError) {
    return noStoreJson({ error: { code: 'file_too_large', message: error.message } }, 413);
  }
  if (error instanceof NotFoundError) {
    return noStoreJson(
      { error: { code: 'not_found', message: 'The requested analysis was not found.' } },
      404,
    );
  }
  if (error instanceof RateLimitedError || error instanceof QuotaExceededError) {
    const retryAfterSeconds = error.retryAfterSeconds ?? 60;
    const daily = error instanceof QuotaExceededError;
    return noStoreJson(
      {
        error: {
          code: daily ? 'provider_quota_exceeded' : 'rate_limited',
          message: daily
            ? 'The shared daily scan allowance is exhausted.'
            : 'Too many requests. Please try again shortly.',
          retryAfterSeconds,
        },
      },
      429,
      { 'retry-after': String(retryAfterSeconds) },
    );
  }
  if (error instanceof UpstreamError || error instanceof MalformedResponseError) {
    return noStoreJson(
      { error: { code: 'provider_error', message: 'The scan provider is unavailable.' } },
      502,
    );
  }
  if (error instanceof ScanProviderError) {
    return noStoreJson(
      { error: { code: 'provider_unavailable', message: 'Scanning is temporarily unavailable.' } },
      503,
      { 'retry-after': String(error.retryAfterSeconds ?? 60) },
    );
  }
  return noStoreJson({ error: { code: 'internal_error', message: 'Something went wrong.' } }, 500);
}

/** Returns a 429 response when the visitor is over budget, otherwise null. */
export async function limitRequest(
  limiter: Limiter,
  request: Request,
  trustProxy: boolean,
  clientIdentity: (ip: string) => string = defaultClientIdentity,
): Promise<Response | null> {
  const ip = getClientIp(request.headers, trustProxy);
  const identity = ip === null ? 'ip:anonymous' : clientIdentity(ip);
  const decision = await limiter.consume(identity);
  if (decision.allowed) {
    return null;
  }
  return noStoreJson(
    {
      error: {
        code: 'rate_limited',
        message: 'Too many requests from your IP address. Please try again shortly.',
        retryAfterSeconds: decision.retryAfterSeconds,
      },
    },
    429,
    { 'retry-after': String(decision.retryAfterSeconds) },
  );
}
