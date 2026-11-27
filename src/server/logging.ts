import 'server-only';
import {
  AuthenticationError,
  MalformedResponseError,
  ScanProviderError,
  ServerNotConfiguredError,
} from './errors';

export interface ApiFailureLog {
  readonly route: string;
  readonly error: unknown;
}

/**
 * The single diagnostic line for a failed API request: route, error class,
 * upstream status (if any) and, for malformed responses, the field name only.
 * Never include the key, headers, bodies, submitted inputs or stack traces.
 */
export function logApiFailure({ route, error }: ApiFailureLog): void {
  const name = error instanceof Error ? error.constructor.name : 'UnknownError';
  const status = error instanceof ScanProviderError ? error.upstreamStatus : undefined;
  const fieldPath = error instanceof MalformedResponseError ? error.fieldPath : undefined;

  let detail = '';
  if (error instanceof ServerNotConfiguredError) {
    detail = ' detail=VT_API_KEY is not set.';
  } else if (error instanceof AuthenticationError) {
    detail = ` detail=VirusTotal rejected the API key (${String(error.upstreamStatus)})`;
  }

  console.error(
    `clearscan.api route=${route} error=${name} status=${status === undefined ? 'none' : String(status)}${
      fieldPath ? ` field=${fieldPath}` : ''
    }${detail}`,
  );
}
