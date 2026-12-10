'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/components/button';
import { VtUploadLink } from '@/components/vt-upload-link';
import { scanCopy } from '@/content/scan';
import type { ScanState } from './scan-machine';

export interface StatusRegionProps {
  readonly state: ScanState;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

function liveText(state: ScanState): string {
  switch (state.kind) {
    case 'submitting':
      return scanCopy.submitting;
    case 'hashing':
      return scanCopy.hashing(state.name);
    case 'checking':
    case 'checking_hash':
      return scanCopy.checking;
    case 'hash_not_found':
      return scanCopy.hashNotFound;
    case 'uploading':
      return scanCopy.uploading(state.name);
    case 'scanning':
      return scanCopy.scanning;
    case 'error':
      // invalid_input is shown by the form's aria-describedby error only.
      return state.error.kind === 'invalid_input'
        ? ''
        : state.error.kind === 'timeout' || state.error.kind === 'quota'
          ? state.error.message
          : scanCopy.errors[state.error.kind];
    case 'too_large':
      return scanCopy.tooLarge(state.name);
    case 'busy':
      return state.retryAfterSeconds > 0
        ? scanCopy.busy(state.retryAfterSeconds)
        : scanCopy.busyDone;
    default:
      return '';
  }
}

/** One persistent live region; progress percentages stay outside it. */
export function StatusRegion({ state, onConfirm, onCancel }: StatusRegionProps): React.JSX.Element {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (state.kind === 'confirm_upload') {
      headingRef.current?.focus();
    }
  }, [state.kind]);

  const isError = state.kind === 'error' && state.error.kind !== 'invalid_input';
  const textClass = isError ? 'text-malicious' : 'text-muted';

  return (
    <>
      <div
        aria-live="polite"
        aria-atomic="true"
        role={isError ? 'alert' : undefined}
        className={`mt-4 min-h-6 text-small ${textClass}`}
      >
        {state.kind === 'busy' && state.retryAfterSeconds > 0 ? (
          <>
            The service is busy. You can try again in{' '}
            <span aria-hidden="true">{state.retryAfterSeconds}</span> seconds.
          </>
        ) : state.kind === 'confirm_upload' ? (
          <div>
            <h2 ref={headingRef} tabIndex={-1} className="w-fit text-body font-semibold">
              {scanCopy.confirmTitle(state.name, state.size)}
            </h2>
            <p className="mt-2 max-w-[65ch]">{scanCopy.confirmBody}</p>
            <div className="mt-4 flex flex-wrap items-center gap-4">
              <Button variant="primary" onClick={onConfirm}>
                {scanCopy.uploadAction}
              </Button>
              <Button variant="link" onClick={onCancel}>
                {scanCopy.cancel}
              </Button>
            </div>
          </div>
        ) : state.kind === 'too_large' ? (
          <>
            {scanCopy.tooLarge(state.name)} <VtUploadLink />
          </>
        ) : (
          liveText(state)
        )}
      </div>

      {state.kind === 'hashing' ? (
        <div className="mt-2 flex items-center gap-3 text-small text-muted">
          <progress
            max={100}
            value={Math.round(Math.min(1, Math.max(0, state.progress)) * 100)}
            aria-label={`Hashing ${state.name}`}
            className="h-1 w-40 accent-accent"
          />
          <span aria-hidden="true">
            {String(Math.round(Math.min(1, Math.max(0, state.progress)) * 100))}%
          </span>
          <Button variant="link" onClick={onCancel}>
            {scanCopy.cancel}
          </Button>
        </div>
      ) : null}
    </>
  );
}
