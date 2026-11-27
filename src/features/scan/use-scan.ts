'use client';

import { useEffect, useReducer, useRef } from 'react';
import { MAX_SCAN_WAIT_SECONDS } from '@/lib/constants';
import { normalizeScanUrl } from '@/lib/url';
import { createFetchScanApi, toScanErrorKind, type ScanApiClient } from './scan-api';
import { scanReducer, type ScanState } from './scan-machine';

export interface UseScanOptions {
  readonly client?: ScanApiClient;
  readonly maxWaitSeconds?: number;
}

export interface UseScanResult {
  readonly state: ScanState;
  readonly submit: (url: string) => void;
  readonly reset: () => void;
}

interface PendingPoll {
  readonly analysisId: string;
  readonly submittedUrl: string;
}

/** Orchestrates the reducer and the API client. The server controls pacing. */
export function useScan(options: UseScanOptions = {}): UseScanResult {
  const [state, dispatch] = useReducer(scanReducer, { kind: 'idle' });
  const stateRef = useRef<ScanState>(state);
  stateRef.current = state;

  const clientRef = useRef<ScanApiClient>(options.client ?? createFetchScanApi());
  const maxWaitSeconds = options.maxWaitSeconds ?? MAX_SCAN_WAIT_SECONDS;
  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const deadlineRef = useRef(0);
  const runRef = useRef(0);
  const mountedRef = useRef(false);
  const hiddenRef = useRef(false);
  const pendingPollRef = useRef<PendingPoll | null>(null);

  function clearTimer(): void {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }

  function cancel(): void {
    runRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    clearTimer();
    pendingPollRef.current = null;
  }

  function schedulePoll(pending: PendingPoll, delaySeconds: number): void {
    clearTimer();
    pendingPollRef.current = pending;
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      if (!mountedRef.current) {
        return;
      }
      if (hiddenRef.current) {
        schedulePoll(pending, delaySeconds);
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

    const controller = new AbortController();
    abortRef.current = controller;
    const outcome = await clientRef.current.getAnalysis(pending.analysisId, controller.signal);
    if (!mountedRef.current || run !== runRef.current) {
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
    if (stateRef.current.kind === 'submitting' || stateRef.current.kind === 'scanning') {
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

    cancel();
    const run = runRef.current;
    deadlineRef.current = Date.now() + maxWaitSeconds * 1000;
    dispatch({ type: 'SUBMIT' });

    const controller = new AbortController();
    abortRef.current = controller;
    void clientRef.current.submitUrl(url, controller.signal).then((outcome) => {
      if (!mountedRef.current || run !== runRef.current) {
        return;
      }
      abortRef.current = null;

      if (outcome.kind === 'result') {
        dispatch({ type: 'RESULT', result: outcome.result, submittedUrl: url });
        return;
      }
      if (outcome.kind === 'queued') {
        const pending = { analysisId: outcome.analysisId, submittedUrl: url };
        dispatch({
          type: 'QUEUED',
          analysisId: outcome.analysisId,
          submittedUrl: url,
          pollAfterSeconds: outcome.pollAfterSeconds,
        });
        schedulePoll(pending, outcome.pollAfterSeconds);
        return;
      }

      if (outcome.failure.kind === 'busy') {
        dispatch({
          type: 'SUBMIT_BUSY',
          retryAfterSeconds: outcome.failure.retryAfterSeconds,
          submittedUrl: url,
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

  function reset(): void {
    cancel();
    dispatch({ type: 'RESET' });
  }

  // Runs once on mount; all callbacks read refs so they never go stale.
  useEffect(() => {
    mountedRef.current = true;
    hiddenRef.current = document.visibilityState === 'hidden';
    const onVisibilityChange = (): void => {
      hiddenRef.current = document.visibilityState === 'hidden';
      if (!hiddenRef.current && stateRef.current.kind === 'scanning' && pendingPollRef.current) {
        schedulePoll(pendingPollRef.current, 0);
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      mountedRef.current = false;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      cancel();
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

  return { state, submit, reset };
}
