'use client';

import { useState, type SyntheticEvent } from 'react';
import { parseScanQuery } from '@/lib/scan-query';
import { Button } from './button';

export interface ScanQueryFormProps {
  readonly onSubmit: (query: string) => void;
  readonly disabled?: boolean;
  readonly errorMessage?: string;
}

export function ScanQueryForm({
  onSubmit,
  disabled = false,
  errorMessage,
}: ScanQueryFormProps): React.JSX.Element {
  const [validationError, setValidationError] = useState<string | null>(null);
  const error = errorMessage ?? validationError;

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const raw = new FormData(event.currentTarget).get('query');
    const parsed = parseScanQuery(typeof raw === 'string' ? raw : '');
    if (parsed.kind === 'invalid') {
      setValidationError(
        'Enter a URL starting with http:// or https://, or a file hash (MD5, SHA-1 or SHA-256).',
      );
      // aria-describedby announces this inline error when focus returns to the field.
      document.getElementById('scan-query')?.focus();
      return;
    }
    setValidationError(null);
    onSubmit(parsed.kind === 'hash' ? parsed.hash : parsed.url);
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <label htmlFor="scan-query" className="block text-body font-semibold">
        URL or file hash
      </label>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
        <input
          id="scan-query"
          name="query"
          type="text"
          inputMode="text"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'scan-query-sharing scan-query-error' : 'scan-query-sharing'}
          placeholder="https://example.com or a file hash"
          className="min-h-11 w-full min-w-0 rounded-control border border-divider bg-background px-3 py-2 text-body text-text focus:border-accent placeholder:text-muted disabled:text-muted"
        />
        <Button type="submit" disabled={disabled}>
          Check
        </Button>
      </div>
      <p id="scan-query-sharing" className="mt-3 text-small text-muted">
        Submitting sends the URL, including its query string, to VirusTotal. Do not submit private
        links or access tokens.
      </p>
      {error ? (
        <p id="scan-query-error" role="alert" className="mt-3 text-small text-malicious">
          {error}
        </p>
      ) : null}
    </form>
  );
}
