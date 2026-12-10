'use client';

import { useEffect, useReducer, useRef } from 'react';
import { MAX_SCAN_WAIT_SECONDS } from '@/lib/constants';
import type { HashFileOptions } from '@/lib/file-hash';
import type { HashAlgorithm } from '@/lib/scan-query';
import { normalizeScanUrl } from '@/lib/url';
import { createFetchScanApi, toScanErrorKind, type ScanApiClient } from './scan-api';
import { scanReducer, type ScanState } from './scan-machine';

type HashFn = (file: File, options: HashFileOptions) => Promise<string>;

/** Loaded only when a file is actually hashed, so the home route stays small. */
const defaultHashFile: HashFn = async (file, options) => {
  const { hashFile } = await import('@/lib/file-hash');
  return hashFile(file, options);
};

export interface UseScanOptions {
  readonly client?: ScanApiClient;
  readonly hashFile?: HashFn;
  readonly maxWaitSeconds?: number;
}

export interface UseScanResult {
  readonly state: ScanState;
  readonly submit: (url: string) => void;
  readonly scanFile: (file: File) => void;
  readonly lookupHash: (hash: string, algorithm: HashAlgorithm) => void;
  readonly confirmUpload: () => void;
  readonly rejectFile: (reason: 'multiple' | 'folder') => void;
  readonly cancel: () => void;
  readonly reset: () => void;
}

interface PendingPoll {
  readonly analysisId: string;
}

const ACTIVE_KINDS: ReadonlyArray<ScanState['kind']> = [
  'submitting',
  'hashing',
  'checking',
  'checking_hash',
  'confirm_upload',
  'uploading',
  'scanning',
];

/** Orchestrates the reducer and injected APIs. The server controls poll pacing. */
export function useScan(options: UseScanOptions = {}): UseScanResult {
  const [state, dispatch] = useReducer(scanReducer, { kind: 'idle' });
  const stateRef = useRef<ScanState>(state);
  stateRef.current = state;

  const clientRef = useRef<ScanApiClient>(options.client ?? createFetchScanApi());
  const hashRef = useRef<HashFn>(options.hashFile ?? defaultHashFile);
  const maxWaitSeconds = options.maxWaitSeconds ?? MAX_SCAN_WAIT_SECONDS;
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadlineRef = useRef(0);
  const nextPollRef = useRef(0);
  const networkTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const runRef = useRef(0);
  const mountedRef = useRef(false);
  const hiddenRef = useRef(false);
  const pendingPollRef = useRef<PendingPoll | null>(null);
  const fileRef = useRef<File | null>(null);

  function isStale(run: number): boolean {
    return !mountedRef.current || run !== runRef.current;
  }

  function clearTimer(): void {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function newController(): AbortController {
    const controller = new AbortController();
    abortRef.current = controller;
    if (networkTimerRef.current) clearTimeout(networkTimerRef.current);
    const wait =
      stateRef.current.kind === 'scanning'
        ? Math.max(0, deadlineRef.current - Date.now())
        : maxWaitSeconds * 1000;
    networkTimerRef.current = setTimeout(() => {
      if (abortRef.current !== controller) return;
      cancelAll();
      dispatch({
        type: 'FAIL',
        errorKind: 'timeout',
        message: 'The request timed out. Please try again.',
      });
    }, wait);
    return controller;
  }

  function cancelAll(): void {
    runRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    clearTimer();
    if (networkTimerRef.current) clearTimeout(networkTimerRef.current);
    pendingPollRef.current = null;
    fileRef.current = null;
  }

  function startDeadline(): void {
    deadlineRef.current = Date.now() + maxWaitSeconds * 1000;
  }

  function isActive(): boolean {
    return (
      ACTIVE_KINDS.includes(stateRef.current.kind) ||
      (stateRef.current.kind === 'busy' && stateRef.current.retryAfterSeconds > 0)
    );
  }

  function schedulePoll(pending: PendingPoll, delaySeconds: number): void {
    clearTimer();
    nextPollRef.current = Date.now() + delaySeconds * 1000;
    if (nextPollRef.current >= deadlineRef.current) {
      const retryAt = new Date(nextPollRef.current).toLocaleString();
      cancelAll();
      dispatch({
        type: 'FAIL',
        errorKind: 'timeout',
        message: `The next check is available after ${retryAt}. Please retry then.`,
      });
      return;
    }
    pendingPollRef.current = pending;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (!mountedRef.current) {
        return;
      }
      if (hiddenRef.current) {
        timerRef.current = setTimeout(
          () => {
            cancelAll();
            dispatch({
              type: 'FAIL',
              errorKind: 'timeout',
              message: 'This scan is taking longer than expected.',
            });
          },
          Math.max(0, deadlineRef.current - Date.now()),
        );
        return;
      }
      void performPoll(pending);
    }, delaySeconds * 1000);
  }

  async function performPoll(pending: PendingPoll): Promise<void> {
    const run = runRef.current;
    if (Date.now() >= deadlineRef.current) {
      dispatch({ type: 'TIMEOUT' });
      pendingPollRef.current = null;
      return;
    }

    const controller = newController();
    const outcome = await clientRef.current.getAnalysis(pending.analysisId, controller.signal);
    if (isStale(run)) {
      return;
    }
    abortRef.current = null;

    if (outcome.kind === 'completed') {
      pendingPollRef.current = null;
      dispatch({ type: 'COMPLETED', result: outcome.result });
      return;
    }
    if (outcome.kind === 'failure') {
      if (outcome.failure.kind === 'busy') {
        dispatch({ type: 'POLL_BUSY', retryAfterSeconds: outcome.failure.retryAfterSeconds });
        schedulePoll(pending, outcome.failure.retryAfterSeconds);
      } else {
        pendingPollRef.current = null;
        dispatch({
          type: 'FAIL',
          errorKind: toScanErrorKind(outcome.failure),
          message: outcome.failure.message,
        });
      }
      return;
    }

    dispatch({
      type: 'PENDING',
      status: outcome.status,
      pollAfterSeconds: outcome.pollAfterSeconds,
    });
    schedulePoll(pending, outcome.pollAfterSeconds);
  }

  function submit(rawUrl: string): void {
    if (isActive()) {
      return;
    }
    const url = normalizeScanUrl(rawUrl);
    if (!url) {
      dispatch({
        type: 'FAIL',
        errorKind: 'invalid_input',
        message: 'Please check what you submitted and try again.',
      });
      return;
    }

    cancelAll();
    const run = runRef.current;
    dispatch({ type: 'SUBMIT_URL', url });

    const controller = newController();
    void clientRef.current.submitUrl(url, controller.signal).then((outcome) => {
      if (isStale(run)) {
        return;
      }
      abortRef.current = null;

      if (outcome.kind === 'result') {
        dispatch({ type: 'RESULT', result: outcome.result, subject: { kind: 'url', url } });
        return;
      }
      if (outcome.kind === 'queued') {
        startDeadline();
        const pending = { analysisId: outcome.analysisId };
        dispatch({
          type: 'QUEUED',
          analysisId: outcome.analysisId,
          subject: { kind: 'url', url },
          pollAfterSeconds: outcome.pollAfterSeconds,
        });
        schedulePoll(pending, outcome.pollAfterSeconds);
        return;
      }
      if (outcome.failure.kind === 'busy') {
        dispatch({
          type: 'SUBMIT_BUSY',
          retryAfterSeconds: outcome.failure.retryAfterSeconds,
        });
      } else {
        dispatch({
          type: 'FAIL',
          errorKind: toScanErrorKind(outcome.failure),
          message: outcome.failure.message,
        });
      }
    });
  }

  function lookupHash(hash: string, algorithm: HashAlgorithm): void {
    if (isActive()) {
      return;
    }
    cancelAll();
    const run = runRef.current;
    dispatch({ type: 'SUBMIT_HASH', hash, algorithm });

    const controller = newController();
    void clientRef.current.lookupByHash(hash, controller.signal).then((outcome) => {
      if (isStale(run)) {
        return;
      }
      abortRef.current = null;

      if (outcome.kind === 'found') {
        dispatch({ type: 'HASH_LOOKUP_FOUND', result: outcome.result });
        return;
      }
      if (outcome.kind === 'not_found') {
        dispatch({ type: 'HASH_LOOKUP_NOT_FOUND' });
        return;
      }
      if (outcome.failure.kind === 'busy') {
        dispatch({
          type: 'SUBMIT_BUSY',
          retryAfterSeconds: outcome.failure.retryAfterSeconds,
        });
      } else {
        dispatch({
          type: 'FAIL',
          errorKind: toScanErrorKind(outcome.failure),
          message: outcome.failure.message,
        });
      }
    });
  }

  function scanFile(file: File): void {
    if (isActive()) {
      return;
    }
    cancelAll();
    const run = runRef.current;
    fileRef.current = file;
    dispatch({ type: 'SUBMIT_FILE', file, name: file.name, size: file.size });

    const controller = newController();
    void (async () => {
      try {
        const sha256 = await hashRef.current(file, {
          signal: controller.signal,
          onProgress: (progress) => {
            if (mountedRef.current && run === runRef.current) {
              dispatch({ type: 'HASH_PROGRESS', progress });
            }
          },
        });
        if (isStale(run)) {
          return;
        }
        dispatch({ type: 'HASHED', sha256 });

        const lookup = await clientRef.current.lookupByHash(sha256, controller.signal);
        if (isStale(run)) {
          return;
        }
        abortRef.current = null;

        if (lookup.kind === 'found') {
          fileRef.current = null;
          dispatch({ type: 'LOOKUP_FOUND', result: lookup.result });
          return;
        }
        if (lookup.kind === 'not_found') {
          dispatch({ type: 'LOOKUP_NOT_FOUND', file });
          return;
        }
        if (lookup.failure.kind === 'busy') {
          fileRef.current = null;
          dispatch({
            type: 'LOOKUP_BUSY',
            retryAfterSeconds: lookup.failure.retryAfterSeconds,
          });
        } else {
          fileRef.current = null;
          dispatch({
            type: 'FAIL',
            errorKind: toScanErrorKind(lookup.failure),
            message: lookup.failure.message,
          });
        }
      } catch (error: unknown) {
        if (isStale(run)) {
          return;
        }
        fileRef.current = null;
        const name = error instanceof Error ? error.name : '';
        if (name === 'EmptyFileError') {
          dispatch({ type: 'FAIL', errorKind: 'empty', message: '' });
        } else if (name === 'FileTooBigToHashError') {
          dispatch({ type: 'FAIL', errorKind: 'too_large', message: '' });
        } else if (name === 'FileUnreadableError') {
          dispatch({ type: 'FAIL', errorKind: 'unreadable', message: '' });
        } else if (name !== 'AbortError') {
          dispatch({ type: 'FAIL', errorKind: 'unknown', message: '' });
        }
      }
    })();
  }

  function confirmUpload(): void {
    const currentFile = fileRef.current;
    if (stateRef.current.kind !== 'confirm_upload' || currentFile === null) {
      return;
    }
    const file = currentFile;
    const run = runRef.current;
    dispatch({ type: 'CONFIRM' });
    const controller = newController();

    void clientRef.current.uploadFile(file, controller.signal).then((outcome) => {
      if (isStale(run)) {
        return;
      }
      abortRef.current = null;
      fileRef.current = null;

      if (outcome.kind === 'queued') {
        startDeadline();
        dispatch({
          type: 'UPLOAD_QUEUED',
          analysisId: outcome.analysisId,
          pollAfterSeconds: outcome.pollAfterSeconds,
        });
        schedulePoll({ analysisId: outcome.analysisId }, outcome.pollAfterSeconds);
        return;
      }
      if (outcome.failure.kind === 'busy') {
        dispatch({
          type: 'UPLOAD_BUSY',
          retryAfterSeconds: outcome.failure.retryAfterSeconds,
        });
      } else if (outcome.failure.kind === 'too_large') {
        dispatch({ type: 'TOO_LARGE' });
      } else {
        dispatch({
          type: 'FAIL',
          errorKind: toScanErrorKind(outcome.failure),
          message: outcome.failure.message,
        });
      }
    });
  }

  function rejectFile(reason: 'multiple' | 'folder'): void {
    if (isActive()) {
      return;
    }
    cancelAll();
    dispatch({ type: 'FAIL', errorKind: reason, message: '' });
  }

  function cancel(): void {
    if (stateRef.current.kind !== 'hashing' && stateRef.current.kind !== 'confirm_upload') {
      return;
    }
    cancelAll();
    dispatch({ type: 'CANCEL' });
  }

  function reset(): void {
    cancelAll();
    dispatch({ type: 'RESET' });
  }

  // Runs once on mount; all callbacks read refs so they never go stale.
  useEffect(() => {
    mountedRef.current = true;
    hiddenRef.current = document.visibilityState === 'hidden';
    const onVisibilityChange = (): void => {
      hiddenRef.current = document.visibilityState === 'hidden';
      if (!hiddenRef.current && stateRef.current.kind === 'scanning' && pendingPollRef.current) {
        schedulePoll(
          pendingPollRef.current,
          Math.max(0, (nextPollRef.current - Date.now()) / 1000),
        );
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      cancelAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const busyRemaining = state.kind === 'busy' ? state.retryAfterSeconds : 0;
  useEffect(() => {
    if (busyRemaining <= 0) {
      return;
    }
    const timer = setTimeout(() => {
      dispatch({ type: 'TICK' });
    }, 1000);
    return () => {
      clearTimeout(timer);
    };
  }, [busyRemaining]);

  return { state, submit, lookupHash, scanFile, confirmUpload, rejectFile, cancel, reset };
}
