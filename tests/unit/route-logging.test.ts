// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  AuthenticationError,
  InvalidInputError,
  MalformedResponseError,
  NotFoundError,
  QuotaExceededError,
  RateLimitedError,
  ServerNotConfiguredError,
  UpstreamError,
} from '@/server/errors';
import { logApiFailure } from '@/server/logging';

const route = 'POST /api/urls';

const errorCases: ReadonlyArray<readonly [string, unknown, string, string]> = [
  ['not found', new NotFoundError(), 'NotFoundError', 'status=404'],
  ['invalid input', new InvalidInputError(400), 'InvalidInputError', 'status=400'],
  ['rate limited', new RateLimitedError(7, 429), 'RateLimitedError', 'status=429'],
  ['quota', new QuotaExceededError(), 'QuotaExceededError', 'status=429'],
  ['upstream', new UpstreamError(502), 'UpstreamError', 'status=502'],
  [
    'malformed',
    new MalformedResponseError('data.attributes.status'),
    'MalformedResponseError',
    'field=data.attributes.status',
  ],
  [
    'unconfigured',
    new ServerNotConfiguredError(),
    'ServerNotConfiguredError',
    'VT_API_KEY is not set.',
  ],
  [
    '401',
    new AuthenticationError(401),
    'AuthenticationError',
    'VirusTotal rejected the API key (401)',
  ],
  [
    '403',
    new AuthenticationError(403),
    'AuthenticationError',
    'VirusTotal rejected the API key (403)',
  ],
];

describe('logApiFailure', () => {
  it.each(errorCases)(
    '%s produces exactly one safe diagnostic line',
    (_label, error, name, expected) => {
      const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      logApiFailure({ route, error });

      expect(spy).toHaveBeenCalledTimes(1);
      const line = String(spy.mock.calls[0]?.[0]);
      expect(line).toContain(`route=${route}`);
      expect(line).toContain(`error=${name}`);
      expect(line).toContain(expected);
      spy.mockRestore();
    },
  );

  it('never logs the key, headers, submitted URL, body values or stack traces', () => {
    const secret = 'vt_test_key_DO_NOT_LOG';
    const submittedUrl = 'https://secret.example/private?token=abc';
    const body = 'response body with private payload';
    const error = new Error(`${secret} ${submittedUrl} ${body}`);
    error.stack = `stack trace with ${secret}`;
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    logApiFailure({ route, error });

    const line = String(spy.mock.calls[0]?.[0]);
    expect(line).not.toContain(secret);
    expect(line).not.toContain(submittedUrl);
    expect(line).not.toContain(body);
    expect(line).not.toContain('stack');
    expect(line).not.toContain('x-apikey');
    spy.mockRestore();
  });
});
