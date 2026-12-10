import 'server-only';

/** Typed domain errors. Messages are deliberately generic: no key, no headers, no raw body. */

export type ScanErrorCode =
  | 'not_found'
  | 'rate_limited'
  | 'quota_exceeded'
  | 'invalid_input'
  | 'upstream_error'
  | 'malformed_response'
  | 'server_unconfigured'
  | 'authentication_failed'
  | 'file_too_large';

export interface ProviderErrorOptions {
  readonly retryAfterSeconds?: number;
  readonly upstreamStatus?: number;
  /** Field name(s) only, never values. */
  readonly fieldPath?: string;
}

export class ScanProviderError extends Error {
  readonly code: ScanErrorCode;
  readonly retryAfterSeconds?: number;
  readonly upstreamStatus?: number;
  readonly fieldPath?: string;

  constructor(code: ScanErrorCode, message: string, options: ProviderErrorOptions = {}) {
    super(message);
    this.name = 'ScanProviderError';
    this.code = code;
    if (options.retryAfterSeconds !== undefined) {
      this.retryAfterSeconds = options.retryAfterSeconds;
    }
    if (options.upstreamStatus !== undefined) {
      this.upstreamStatus = options.upstreamStatus;
    }
    if (options.fieldPath !== undefined) {
      this.fieldPath = options.fieldPath;
    }
  }
}

/** A missing file report is a normal lookup outcome, not a failure. */
export class NotFoundError extends ScanProviderError {
  constructor() {
    super('not_found', 'No existing report was found for this file.', { upstreamStatus: 404 });
    this.name = 'NotFoundError';
  }
}

export class RateLimitedError extends ScanProviderError {
  constructor(retryAfterSeconds?: number, upstreamStatus?: number) {
    super('rate_limited', 'Too many requests. Please try again shortly.', {
      retryAfterSeconds,
      upstreamStatus,
    });
    this.name = 'RateLimitedError';
  }
}

export class QuotaExceededError extends ScanProviderError {
  constructor(retryAfterSeconds?: number) {
    super('quota_exceeded', 'The shared daily scan quota is exhausted. Please try again later.', {
      retryAfterSeconds,
      upstreamStatus: 429,
    });
    this.name = 'QuotaExceededError';
  }
}

export class InvalidInputError extends ScanProviderError {
  constructor(upstreamStatus?: number) {
    super('invalid_input', 'The scan provider rejected this request.', { upstreamStatus });
    this.name = 'InvalidInputError';
  }
}

export class UpstreamError extends ScanProviderError {
  constructor(upstreamStatus?: number) {
    super('upstream_error', 'The scan provider is temporarily unavailable.', { upstreamStatus });
    this.name = 'UpstreamError';
  }
}

export class MalformedResponseError extends ScanProviderError {
  constructor(fieldPath?: string) {
    super('malformed_response', 'The scan provider returned an unexpected response.', {
      fieldPath,
    });
    this.name = 'MalformedResponseError';
  }
}

export class AuthenticationError extends ScanProviderError {
  constructor(upstreamStatus: 401 | 403) {
    super('authentication_failed', 'Scanning is temporarily unavailable.', { upstreamStatus });
    this.name = 'AuthenticationError';
  }
}

export class FileTooLargeError extends ScanProviderError {
  constructor() {
    super('file_too_large', 'This file is too large to upload here. The limit is 4 MB.');
    this.name = 'FileTooLargeError';
  }
}

export class ServerNotConfiguredError extends ScanProviderError {
  constructor() {
    super('server_unconfigured', 'Scanning is temporarily unavailable.');
    this.name = 'ServerNotConfiguredError';
  }
}
