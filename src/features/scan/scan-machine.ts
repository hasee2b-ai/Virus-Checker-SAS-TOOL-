import { UPLOAD_MAX_BYTES } from '@/lib/constants';
import type { HashAlgorithm } from '@/lib/scan-query';
import type { AnalysisStatus, ScanResult } from '@/types';

export type ScanSubject =
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'hash'; readonly hash: string; readonly algorithm: HashAlgorithm }
  | {
      readonly kind: 'file';
      readonly name: string;
      readonly size: number;
      readonly sha256: string;
    };

export type ScanErrorKind =
  | 'invalid_input'
  | 'busy'
  | 'unavailable'
  | 'quota'
  | 'unknown'
  | 'timeout'
  | 'too_large'
  | 'unreadable'
  | 'empty'
  | 'multiple'
  | 'folder';

export type ScanState =
  | { readonly kind: 'idle' }
  | { readonly kind: 'submitting' }
  | {
      readonly kind: 'hashing';
      readonly name: string;
      readonly size: number;
      readonly progress: number;
    }
  | {
      readonly kind: 'checking';
      readonly name: string;
      readonly size: number;
      readonly sha256: string;
    }
  | { readonly kind: 'checking_hash'; readonly hash: string; readonly algorithm: HashAlgorithm }
  | { readonly kind: 'hash_not_found'; readonly hash: string; readonly algorithm: HashAlgorithm }
  | {
      readonly kind: 'confirm_upload';
      readonly file: File;
      readonly name: string;
      readonly size: number;
      readonly sha256: string;
    }
  | {
      readonly kind: 'uploading';
      readonly name: string;
      readonly size: number;
      readonly sha256: string;
    }
  | {
      readonly kind: 'too_large';
      readonly name: string;
      readonly size: number;
      readonly sha256: string;
    }
  | {
      readonly kind: 'scanning';
      readonly analysisId: string;
      readonly subject: ScanSubject;
      readonly pollAfterSeconds: number;
      readonly uploaded: boolean;
    }
  | {
      readonly kind: 'done';
      readonly result: ScanResult;
      readonly subject: ScanSubject;
      readonly uploaded: boolean;
    }
  | {
      readonly kind: 'error';
      readonly error: { readonly kind: ScanErrorKind; readonly message: string };
    }
  | { readonly kind: 'busy'; readonly retryAfterSeconds: number };

export type ScanEvent =
  | { readonly type: 'SUBMIT_URL'; readonly url: string }
  | { readonly type: 'SUBMIT_HASH'; readonly hash: string; readonly algorithm: HashAlgorithm }
  | {
      readonly type: 'SUBMIT_FILE';
      readonly file: File;
      readonly name: string;
      readonly size: number;
    }
  | { readonly type: 'SUBMIT_BUSY'; readonly retryAfterSeconds: number }
  | { readonly type: 'HASH_PROGRESS'; readonly progress: number }
  | { readonly type: 'HASHED'; readonly sha256: string }
  | { readonly type: 'LOOKUP_FOUND'; readonly result: ScanResult }
  | { readonly type: 'LOOKUP_NOT_FOUND'; readonly file: File }
  | { readonly type: 'LOOKUP_BUSY'; readonly retryAfterSeconds: number }
  | { readonly type: 'HASH_LOOKUP_FOUND'; readonly result: ScanResult }
  | { readonly type: 'HASH_LOOKUP_NOT_FOUND' }
  | { readonly type: 'CONFIRM' }
  | {
      readonly type: 'UPLOAD_QUEUED';
      readonly analysisId: string;
      readonly pollAfterSeconds: number;
    }
  | { readonly type: 'UPLOAD_BUSY'; readonly retryAfterSeconds: number }
  | { readonly type: 'TOO_LARGE' }
  | {
      readonly type: 'QUEUED';
      readonly analysisId: string;
      readonly subject: ScanSubject;
      readonly pollAfterSeconds: number;
    }
  | { readonly type: 'RESULT'; readonly result: ScanResult; readonly subject: ScanSubject }
  | { readonly type: 'PENDING'; readonly status: AnalysisStatus; readonly pollAfterSeconds: number }
  | { readonly type: 'COMPLETED'; readonly result: ScanResult }
  | { readonly type: 'POLL_BUSY'; readonly retryAfterSeconds: number }
  | { readonly type: 'FAIL'; readonly errorKind: ScanErrorKind; readonly message: string }
  | { readonly type: 'TIMEOUT' }
  | { readonly type: 'TICK' }
  | { readonly type: 'CANCEL' }
  | { readonly type: 'RESET' };

function fileSubject(state: {
  readonly name: string;
  readonly size: number;
  readonly sha256: string;
}): ScanSubject {
  return { kind: 'file', name: state.name, size: state.size, sha256: state.sha256 };
}

/** Pure reducer. Events that do not apply to the current state are ignored. */
export function scanReducer(state: ScanState, event: ScanEvent): ScanState {
  switch (state.kind) {
    case 'idle':
    case 'done':
    case 'error':
    case 'too_large':
    case 'hash_not_found':
      if (event.type === 'SUBMIT_URL') {
        return { kind: 'submitting' };
      }
      if (event.type === 'SUBMIT_HASH') {
        return { kind: 'checking_hash', hash: event.hash, algorithm: event.algorithm };
      }
      if (event.type === 'SUBMIT_FILE') {
        return { kind: 'hashing', name: event.name, size: event.size, progress: 0 };
      }
      // A rejected file (empty, folder, several files) can arrive from any settled state.
      if (event.type === 'FAIL') {
        return { kind: 'error', error: { kind: event.errorKind, message: event.message } };
      }
      return event.type === 'RESET' ? { kind: 'idle' } : state;

    case 'submitting':
      switch (event.type) {
        case 'QUEUED':
          return {
            kind: 'scanning',
            analysisId: event.analysisId,
            subject: event.subject,
            pollAfterSeconds: event.pollAfterSeconds,
            uploaded: false,
          };
        case 'RESULT':
          return { kind: 'done', result: event.result, subject: event.subject, uploaded: false };
        case 'SUBMIT_BUSY':
          return { kind: 'busy', retryAfterSeconds: event.retryAfterSeconds };
        case 'FAIL':
          return { kind: 'error', error: { kind: event.errorKind, message: event.message } };
        case 'RESET':
          return { kind: 'idle' };
        default:
          return state;
      }

    case 'hashing':
      if (event.type === 'HASH_PROGRESS') {
        return { ...state, progress: event.progress };
      }
      if (event.type === 'HASHED') {
        return { kind: 'checking', name: state.name, size: state.size, sha256: event.sha256 };
      }
      if (event.type === 'FAIL') {
        return { kind: 'error', error: { kind: event.errorKind, message: event.message } };
      }
      return event.type === 'CANCEL' || event.type === 'RESET' ? { kind: 'idle' } : state;

    case 'checking':
      if (event.type === 'LOOKUP_FOUND') {
        return { kind: 'done', result: event.result, subject: fileSubject(state), uploaded: false };
      }
      if (event.type === 'LOOKUP_NOT_FOUND') {
        return state.size <= UPLOAD_MAX_BYTES
          ? {
              kind: 'confirm_upload',
              file: event.file,
              name: state.name,
              size: state.size,
              sha256: state.sha256,
            }
          : {
              kind: 'too_large',
              name: state.name,
              size: state.size,
              sha256: state.sha256,
            };
      }
      if (event.type === 'LOOKUP_BUSY') {
        return { kind: 'busy', retryAfterSeconds: event.retryAfterSeconds };
      }
      if (event.type === 'FAIL') {
        return { kind: 'error', error: { kind: event.errorKind, message: event.message } };
      }
      return state;

    case 'checking_hash':
      if (event.type === 'HASH_LOOKUP_FOUND') {
        return {
          kind: 'done',
          result: event.result,
          subject: { kind: 'hash', hash: state.hash, algorithm: state.algorithm },
          uploaded: false,
        };
      }
      if (event.type === 'HASH_LOOKUP_NOT_FOUND') {
        return { kind: 'hash_not_found', hash: state.hash, algorithm: state.algorithm };
      }
      if (event.type === 'LOOKUP_BUSY' || event.type === 'SUBMIT_BUSY') {
        return { kind: 'busy', retryAfterSeconds: event.retryAfterSeconds };
      }
      if (event.type === 'FAIL') {
        return { kind: 'error', error: { kind: event.errorKind, message: event.message } };
      }
      return state;

    case 'confirm_upload':
      if (event.type === 'CONFIRM') {
        return { kind: 'uploading', name: state.name, size: state.size, sha256: state.sha256 };
      }
      return event.type === 'CANCEL' || event.type === 'RESET' ? { kind: 'idle' } : state;

    case 'uploading':
      if (event.type === 'UPLOAD_QUEUED') {
        return {
          kind: 'scanning',
          analysisId: event.analysisId,
          subject: fileSubject(state),
          pollAfterSeconds: event.pollAfterSeconds,
          uploaded: true,
        };
      }
      if (event.type === 'TOO_LARGE') {
        return { kind: 'too_large', name: state.name, size: state.size, sha256: state.sha256 };
      }
      if (event.type === 'UPLOAD_BUSY') {
        return { kind: 'busy', retryAfterSeconds: event.retryAfterSeconds };
      }
      if (event.type === 'FAIL') {
        return { kind: 'error', error: { kind: event.errorKind, message: event.message } };
      }
      return state;

    case 'scanning':
      if (event.type === 'PENDING') {
        return { ...state, pollAfterSeconds: event.pollAfterSeconds };
      }
      if (event.type === 'COMPLETED') {
        return {
          kind: 'done',
          result: event.result,
          subject: state.subject,
          uploaded: state.uploaded,
        };
      }
      if (event.type === 'POLL_BUSY') {
        return { ...state, pollAfterSeconds: event.retryAfterSeconds };
      }
      if (event.type === 'FAIL' || event.type === 'TIMEOUT') {
        return {
          kind: 'error',
          error:
            event.type === 'TIMEOUT'
              ? { kind: 'timeout', message: 'This scan is taking longer than expected.' }
              : { kind: event.errorKind, message: event.message },
        };
      }
      return event.type === 'RESET' ? { kind: 'idle' } : state;

    case 'busy':
      if (event.type === 'TICK') {
        return { ...state, retryAfterSeconds: Math.max(0, state.retryAfterSeconds - 1) };
      }
      if (event.type === 'SUBMIT_URL' && state.retryAfterSeconds === 0) {
        return { kind: 'submitting' };
      }
      if (event.type === 'SUBMIT_FILE' && state.retryAfterSeconds === 0) {
        return { kind: 'hashing', name: event.name, size: event.size, progress: 0 };
      }
      if (event.type === 'SUBMIT_HASH' && state.retryAfterSeconds === 0) {
        return { kind: 'checking_hash', hash: event.hash, algorithm: event.algorithm };
      }
      return event.type === 'RESET' ? { kind: 'idle' } : state;

    default:
      return state;
  }
}
