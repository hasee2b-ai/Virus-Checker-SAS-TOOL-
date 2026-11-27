import type { FetchInit, FetchLike, FetchResponse } from '@/server/clients/virus-total-client';

export interface StubResponse {
  readonly ok: boolean;
  readonly status: number;
  json(): Promise<unknown>;
}

export function jsonResponse(body: unknown, status = 200): StubResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  };
}

export function brokenJsonResponse(status = 200): StubResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => {
      throw new SyntaxError('Unexpected end of JSON input');
    },
  };
}

export interface CapturedFetchCall {
  readonly url: string;
  readonly init: FetchInit;
}

/** Returns responses in order (last one repeats) and records every call. */
export function createFetchStub(responses: readonly FetchResponse[]): {
  fetchFn: FetchLike;
  calls: CapturedFetchCall[];
} {
  const calls: CapturedFetchCall[] = [];
  let index = 0;
  const fetchFn: FetchLike = async (url, init) => {
    calls.push({ url, init });
    const response = responses[Math.min(index, responses.length - 1)];
    if (!response) {
      throw new Error('No stub response configured');
    }
    index += 1;
    return response;
  };
  return { fetchFn, calls };
}
