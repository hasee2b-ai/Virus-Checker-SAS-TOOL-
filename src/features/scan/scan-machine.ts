import type { AnalysisStatus, ScanResult } from '@/types';

export type ScanErrorKind = 'invalid_input' | 'busy' | 'unavailable' | 'unknown' | 'timeout';

export type ScanState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'submitting' }
  | {
      readonly kind: 'scanning';
      readonly analysisId: string;
      readonly submittedUrl: string;
      readonly pollAfterSeconds: number;
    }
  | { readonly kind: 'done'; readonly result: ScanResult; readonly submittedUrl: string }
  | {
      readonly kind: 'error';
      readonly error: { readonly kind: ScanErrorKind; readonly message: string };
    }
  | {
      readonly kind: 'busy';
      readonly retryAfterSeconds: number;
      readonly submittedUrl: string;
    };

export type ScanEvent =
  | { readonly type: 'SUBMIT' }
  | { readonly type: 'RESET' }
  | { readonly type: 'TICK' }
  | {
      readonly type: 'QUEUED';
      readonly analysisId: string;
      readonly submittedUrl: string;
      readonly pollAfterSeconds: number;
    }
  | { readonly type: 'RESULT'; readonly result: ScanResult; readonly submittedUrl: string }
  | { readonly type: 'PENDING'; readonly status: AnalysisStatus; readonly pollAfterSeconds: number }
  | { readonly type: 'COMPLETED'; readonly result: ScanResult }
  | { readonly type: 'POLL_BUSY'; readonly retryAfterSeconds: number }
  | {
      readonly type: 'SUBMIT_BUSY';
      readonly retryAfterSeconds: number;
      readonly submittedUrl: string;
    }
  | { readonly type: 'FAIL'; readonly errorKind: ScanErrorKind; readonly message: string }
  | { readonly type: 'TIMEOUT' };

/** Pure reducer. Events that do not apply to the current state are ignored. */
export function scanReducer(state: ScanState, event: ScanEvent): ScanState {
  switch (state.kind) {
    case 'idle':
      return event.type === 'SUBMIT' ? { kind: 'submitting' } : state;

    case 'submitting':
      switch (event.type) {
        case 'QUEUED':
          return {
            kind: 'scanning',
            analysisId: event.analysisId,
            submittedUrl: event.submittedUrl,
            pollAfterSeconds: event.pollAfterSeconds,
          };
        case 'RESULT':
          return { kind: 'done', result: event.result, submittedUrl: event.submittedUrl };
        case 'SUBMIT_BUSY':
          return {
            kind: 'busy',
            retryAfterSeconds: event.retryAfterSeconds,
            submittedUrl: event.submittedUrl,
          };
        case 'FAIL':
          return { kind: 'error', error: { kind: event.errorKind, message: event.message } };
        case 'RESET':
          return { kind: 'idle' };
        default:
          return state;
      }

    case 'scanning':
      switch (event.type) {
        case 'PENDING':
          return { ...state, pollAfterSeconds: event.pollAfterSeconds };
        case 'COMPLETED':
          return { kind: 'done', result: event.result, submittedUrl: state.submittedUrl };
        case 'POLL_BUSY':
          return { ...state, pollAfterSeconds: event.retryAfterSeconds };
        case 'FAIL':
        case 'TIMEOUT':
          return {
            kind: 'error',
            error: {
              kind: event.type === 'TIMEOUT' ? 'timeout' : event.errorKind,
              message:
                event.type === 'TIMEOUT'
                  ? 'This scan is taking longer than expected.'
                  : event.message,
            },
          };
        case 'RESET':
          return { kind: 'idle' };
        default:
          return state;
      }

    case 'busy':
      if (event.type === 'TICK') {
        return { ...state, retryAfterSeconds: Math.max(0, state.retryAfterSeconds - 1) };
      }
      if (event.type === 'SUBMIT' && state.retryAfterSeconds === 0) {
        return { kind: 'submitting' };
      }
      return event.type === 'RESET' ? { kind: 'idle' } : state;

    case 'done':
    case 'error':
      if (event.type === 'SUBMIT') {
        return { kind: 'submitting' };
      }
      if (event.type === 'RESET') {
        return { kind: 'idle' };
      }
      return state;
  }
}
