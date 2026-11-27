'use client';

import type { ScanState } from './scan-machine';

function steadyMessage(state: ScanState): string {
  switch (state.kind) {
    case 'submitting':
      return 'Submitting...';
    case 'scanning':
      return 'Scanning. This can take longer when the service is busy.';
    case 'error':
      // invalid_input belongs to the form's aria-describedby error, not here.
      return state.error.kind === 'invalid_input' ? '' : state.error.message;
    default:
      return '';
  }
}

/** One persistent live region. Busy countdowns are visible but hidden from AT. */
export function StatusRegion({ state }: { readonly state: ScanState }): React.JSX.Element {
  const isError = state.kind === 'error' && state.error.kind !== 'invalid_input';
  const textClass = isError ? 'text-malicious' : 'text-muted';

  return (
    <div
      aria-live="polite"
      aria-atomic="true"
      role={isError ? 'alert' : undefined}
      className={`mt-4 min-h-6 text-small ${textClass}`}
    >
      {state.kind === 'busy' ? (
        state.retryAfterSeconds > 0 ? (
          <>
            The service is busy. You can try again in{' '}
            <span aria-hidden="true">{state.retryAfterSeconds}</span> seconds.
          </>
        ) : (
          'You can try again now.'
        )
      ) : (
        steadyMessage(state)
      )}
    </div>
  );
}
