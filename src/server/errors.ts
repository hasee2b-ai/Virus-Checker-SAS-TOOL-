import 'server-only';

/** Typed domain errors. Messages are deliberately generic: no key, no headers, no raw body. */

export type ScanErrorCode =
  | 'not_found'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'invalid_input'
  | 'upstream_error'
  | 'malformed_response'
  | 'server_unconfigured';

export class ScanProviderError extends Error {
  readonly code: ScanErrorCode;
  readonly retryAfterSeconds?: number;

  constructor(code: ScanErrorCode, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ScanProviderError';
    this.code = code;
    if (retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = retryAfterSeconds;
    }
  }
}

/** A missing file report is a normal lookup outcome, not a failure. */
export class NotFoundError extends ScanProviderError {
  constructor() {
    super('not_found', 'No existing report was found for this file.');
    this.name = 'NotFoundError';
  }
}

export class RateLimitedError extends ScanProviderError {
  constructor(retryAfterSeconds?: number) {
    super('rate_limited', 'Too many requests. Please try again shortly.', retryAfterSeconds);
    this.name = 'RateLimitedError';
  }
}

export class QuotaExceededError extends ScanProviderError {
  constructor() {
    super('quota_exceeded', 'The shared scan quota is exhausted. Please try again later.');
    this.name = 'QuotaExceededError';
  }
}

export class InvalidInputError extends ScanProviderError {
  constructor() {
    super('invalid_input', 'The scan provider rejected this request.');
    this.name = 'InvalidInputError';
  }
}

export class UpstreamError extends ScanProviderError {
  constructor() {
    super('upstream_error', 'The scan provider is temporarily unavailable.');
    this.name = 'UpstreamError';
  }
}

export class MalformedResponseError extends ScanProviderError {
  constructor() {
    super('malformed_response', 'The scan provider returned an unexpected response.');
    this.name = 'MalformedResponseError';
  }
}

export class ServerNotConfiguredError extends ScanProviderError {
  constructor() {
    super('server_unconfigured', 'Scanning is temporarily unavailable.');
    this.name = 'ServerNotConfiguredError';
  }
}
