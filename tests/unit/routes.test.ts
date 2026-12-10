// @vitest-environment node
import { beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { GET as getFileRoute } from '@/app/api/files/[hash]/route';
import { GET as getAnalysisRoute } from '@/app/api/analysis/[id]/route';
import { POST as postUrlRoute } from '@/app/api/urls/route';
import { getConfiguredServerInfrastructure } from '@/server/container';
import type { ServerInfrastructure } from '@/server/container';
import type { ScanResult } from '@/types';
import { InMemoryRateLimiter } from '@/server/rate-limit/in-memory-rate-limiter';
import {
  AuthenticationError,
  MalformedResponseError,
  NotFoundError,
  QuotaExceededError,
  RateLimitedError,
  ServerNotConfiguredError,
  UpstreamError,
} from '@/server/errors';

vi.mock('@/server/container', () => ({ getConfiguredServerInfrastructure: vi.fn() }));

const KEY_SECRET = 'route_test_secret_must_not_leak';
const HASH = 'a'.repeat(64);
const ID = 'analysis-123';
const result: ScanResult = {
  analysisId: HASH,
  verdict: 'clean',
  detections: 0,
  suspiciousCount: 0,
  totalEngines: 1,
  engines: [],
  details: { kind: 'url', url: 'https://example.com/', finalUrl: null },
  permalink: 'https://example.com/report',
};

const mockedInfra = vi.mocked(getConfiguredServerInfrastructure);
let lookupByHash: MockInstance;
let submitUrl: MockInstance;
let getAnalysis: MockInstance;

function limiter(maxRequests: number) {
  return new InMemoryRateLimiter({
    now: () => 0,
    windowMs: 60_000,
    maxRequests,
    maxKeys: 100,
    strategy: 'fixed',
  });
}

interface RequestOptions {
  readonly method?: string;
  readonly body?: string;
  readonly contentType?: string;
  readonly ip?: string;
}

function request(url: string, options: RequestOptions = {}): Request {
  const headers: Record<string, string> = { 'x-forwarded-for': options.ip ?? '1.2.3.4' };
  if (options.contentType) {
    headers['content-type'] = options.contentType;
  }
  return new Request(`https://clearscan.test${url}`, {
    method: options.method,
    headers,
    body: options.body,
  });
}

function jsonPost(body: string | object, contentType = 'application/json'): Request {
  return request('/api/urls', {
    method: 'POST',
    contentType,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function assertNoStore(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('no-store');
}

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  lookupByHash = vi.fn().mockResolvedValue({ kind: 'found', result });
  submitUrl = vi.fn().mockResolvedValue({ kind: 'queued', analysisId: ID, pollAfterSeconds: 15 });
  getAnalysis = vi
    .fn()
    .mockResolvedValue({ kind: 'pending', status: 'queued', pollAfterSeconds: 15 });
  mockedInfra.mockReset();
  mockedInfra.mockReturnValue({
    trustProxy: true,
    scanService: { lookupByHash, submitUrl, getAnalysis },
    ipLimiters: { lookup: limiter(10), submit: limiter(10), poll: limiter(10) },
  } as unknown as ServerInfrastructure);
});

describe('API routes: validation', () => {
  it('returns a cached file report', async () => {
    const response = await getFileRoute(request('/api/files'), {
      params: Promise.resolve({ hash: HASH.toUpperCase() }),
    });
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ kind: 'found', result });
    expect(lookupByHash).toHaveBeenCalledWith(HASH);
    assertNoStore(response);
  });

  it.each([
    ['a'.repeat(32), 32],
    ['B'.repeat(40), 40],
    ['C'.repeat(64), 64],
  ])('accepts %i-hex hash %s in either case', async (hash, length) => {
    const response = await getFileRoute(request('/api/files'), {
      params: Promise.resolve({ hash }),
    });
    expect(response.status).toBe(200);
    expect(lookupByHash).toHaveBeenCalledWith(hash.toLowerCase());
    expect(hash.length).toBe(length);
  });

  it.each([
    'nope',
    'g'.repeat(64),
    'a'.repeat(65),
    'a'.repeat(63),
    '0x' + 'a'.repeat(62),
    '%2Fetc%2Fpasswd',
    '..',
  ])('rejects invalid hash %s without calling the service', async (sha256) => {
    const response = await getFileRoute(request('/api/files'), {
      params: Promise.resolve({ hash: sha256 }),
    });
    expect(response.status).toBe(400);
    expect(lookupByHash).not.toHaveBeenCalled();
    assertNoStore(response);
  });

  it.each([
    ['wrong content type', jsonPost({ url: 'https://example.com' }, 'text/plain')],
    ['malformed JSON', jsonPost('{oops')],
    ['missing url', jsonPost({})],
    ['wrong type', jsonPost({ url: 42 })],
    ['ftp scheme', jsonPost({ url: 'ftp://example.com' })],
    ['embedded credentials', jsonPost({ url: 'https://user:pass@example.com' })],
    ['localhost', jsonPost({ url: 'http://localhost/' })],
    ['private IP', jsonPost({ url: 'http://10.0.0.5/' })],
    ['link-local', jsonPost({ url: 'http://169.254.169.254/' })],
    ['oversized', jsonPost({ url: `https://example.com/${'a'.repeat(2048)}` })],
  ])('rejects %s without calling the service', async (_label, req) => {
    const response = await postUrlRoute(req);
    expect(response.status).toBe(400);
    expect(submitUrl).not.toHaveBeenCalled();
    assertNoStore(response);
  });

  it('accepts a public URL and returns the queued DTO', async () => {
    const response = await postUrlRoute(jsonPost({ url: 'HTTPS://Example.COM/#x' }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      kind: 'queued',
      analysisId: ID,
      pollAfterSeconds: 15,
    });
    expect(submitUrl).toHaveBeenCalledWith('https://example.com/');
    assertNoStore(response);
  });

  it.each(['short', 'bad id!', 'has spaces', 'x'.repeat(257)])(
    'rejects invalid analysis id %s',
    async (id) => {
      const response = await getAnalysisRoute(request('/api/analysis'), {
        params: Promise.resolve({ id }),
      });
      expect(response.status).toBe(400);
      expect(getAnalysis).not.toHaveBeenCalled();
      assertNoStore(response);
    },
  );

  it('returns pending and completed analysis DTOs', async () => {
    const pending = await getAnalysisRoute(request('/api/analysis'), {
      params: Promise.resolve({ id: ID }),
    });
    await expect(pending.json()).resolves.toMatchObject({ kind: 'pending', status: 'queued' });
    expect(getAnalysis).toHaveBeenCalledWith(ID);

    getAnalysis.mockResolvedValue({ kind: 'completed', result });
    const completed = await getAnalysisRoute(request('/api/analysis'), {
      params: Promise.resolve({ id: ID }),
    });
    await expect(completed.json()).resolves.toEqual({ kind: 'completed', result });
    assertNoStore(completed);
  });
});

describe('API routes: analysis id shapes', () => {
  it.each([
    'NjY0MjRlOTFjMDIyYTkyNWM0NjU2NWQzYWNlMzFmZmI6MTQ3NTA0ODI3Nw==',
    'NjY0MjRlOTFjMDIyYTkyNWM0NjU2NWQzYWNlMzFmZmI6MTQ3NTA0ODI3Nw=',
  ])('round-trips a URL-encoded analysis id', async (id) => {
    const encoded = encodeURIComponent(id);
    expect(encoded).toContain('%3D');
    const response = await getAnalysisRoute(request('/api/analysis'), {
      params: Promise.resolve({ id: encoded }),
    });
    expect(response.status).toBe(200);
    expect(getAnalysis).toHaveBeenCalledWith(id);
  });
});

describe('API routes: throttling and errors', () => {
  it('rate-limits per IP before touching the service', async () => {
    mockedInfra.mockReturnValue({
      scanService: { lookupByHash, submitUrl, getAnalysis },
      ipLimiters: { lookup: limiter(1), submit: limiter(10), poll: limiter(10) },
    } as unknown as ServerInfrastructure);

    const first = await getFileRoute(request('/api/files'), {
      params: Promise.resolve({ hash: HASH }),
    });
    const second = await getFileRoute(request('/api/files'), {
      params: Promise.resolve({ hash: HASH }),
    });

    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(second.headers.get('retry-after')).toBeTruthy();
    expect(lookupByHash).toHaveBeenCalledTimes(1);
    assertNoStore(second);
  });

  it.each([
    [new RateLimitedError(7), 429],
    [new QuotaExceededError(), 429],
    [new UpstreamError(), 502],
    [new MalformedResponseError(), 502],
    [new NotFoundError(), 404],
    [new Error(`x-apikey: ${KEY_SECRET} at line 42`), 500],
  ])('maps %s to status %i with a generic body', async (error, status) => {
    lookupByHash.mockRejectedValue(error);
    const response = await getFileRoute(request('/api/files'), {
      params: Promise.resolve({ hash: HASH }),
    });

    expect(response.status).toBe(status);
    const body = await response.text();
    expect(body).not.toContain(KEY_SECRET);
    expect(body).not.toContain('at line 42');
    assertNoStore(response);
  });

  it('adds Retry-After for upstream rate limits', async () => {
    lookupByHash.mockRejectedValue(new RateLimitedError(7));
    const response = await getFileRoute(request('/api/files'), {
      params: Promise.resolve({ hash: HASH }),
    });
    expect(response.headers.get('retry-after')).toBe('7');
    await expect(response.json()).resolves.toMatchObject({
      error: { retryAfterSeconds: 7 },
    });
  });

  it.each([401, 403] as const)('maps a VirusTotal %i to a generic 503', async (status) => {
    lookupByHash.mockRejectedValue(new AuthenticationError(status));
    const response = await getFileRoute(request('/api/files'), {
      params: Promise.resolve({ hash: HASH }),
    });

    expect(response.status).toBe(503);
    const body = await response.text();
    expect(body).not.toContain('key');
    expect(body).not.toContain('apikey');
    assertNoStore(response);
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining(`VirusTotal rejected the API key (${String(status)})`),
    );
  });

  it('returns a generic 503 when the server is unconfigured', async () => {
    mockedInfra.mockImplementation(() => {
      throw new ServerNotConfiguredError();
    });
    const response = await getFileRoute(request('/api/files'), {
      params: Promise.resolve({ hash: HASH }),
    });
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      error: { message: 'Scanning is temporarily unavailable.' },
    });
    assertNoStore(response);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('VT_API_KEY is not set.'));
  });
});
