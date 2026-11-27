/** Request/response contracts shared by our own API routes and the browser. */

export type ApiErrorCode =
  | 'invalid_input'
  | 'invalid_url'
  | 'file_too_large'
  | 'rate_limited'
  | 'provider_quota_exceeded'
  | 'provider_unavailable'
  | 'not_found'
  | 'internal_error';

export interface ApiErrorBody {
  readonly error: {
    readonly code: ApiErrorCode;
    readonly message: string;
    readonly retryAfterSeconds?: number;
  };
}

export interface FileLookupRequest {
  readonly sha256: string;
}

export interface UrlScanRequest {
  readonly url: string;
}

export interface UploadTicketRequest {
  readonly size: number;
}
