'use client';

import { useState, type SyntheticEvent } from 'react';
import { isPublicHttpUrl, normalizeScanUrl } from '@/lib/url';
import { Button } from './button';

export interface UrlScanFormProps {
  readonly onSubmit: (url: string) => void;
  readonly disabled?: boolean;
  readonly errorMessage?: string;
}

export function UrlScanForm({
  onSubmit,
  disabled = false,
  errorMessage,
}: UrlScanFormProps): React.JSX.Element {
  const [validationError, setValidationError] = useState<string | null>(null);
  const error = errorMessage ?? validationError;

  function handleSubmit(event: SyntheticEvent<HTMLFormElement>): void {
    event.preventDefault();
    const rawUrl = new FormData(event.currentTarget).get('url');
    const normalized = normalizeScanUrl(typeof rawUrl === 'string' ? rawUrl : '');
    if (!normalized || !isPublicHttpUrl(normalized)) {
      setValidationError('Enter a public http or https URL.');
      return;
    }
    setValidationError(null);
    onSubmit(normalized);
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      <label htmlFor="scan-url" className="block text-body font-semibold">
        URL to scan
      </label>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row">
        <input
          id="scan-url"
          name="url"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? 'scan-url-error' : undefined}
          placeholder="https://example.com"
          className="min-h-11 w-full min-w-0 rounded-control border border-divider bg-background px-3 py-2 text-body text-text focus:border-accent placeholder:text-muted disabled:text-muted"
        />
        <Button type="submit" disabled={disabled}>
          Scan URL
        </Button>
      </div>
      {error ? (
        <p id="scan-url-error" role="alert" className="mt-3 text-small text-malicious">
          {error}
        </p>
      ) : null}
    </form>
  );
}
