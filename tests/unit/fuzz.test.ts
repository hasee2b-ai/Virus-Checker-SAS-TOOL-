// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as postFiles } from '@/app/api/files/route';
import { POST as postUrls } from '@/app/api/urls/route';
import { getConfiguredServerInfrastructure } from '@/server/container';
import { FILE_NAME_MAX_LENGTH } from '@/lib/constants';
import { describeDetections } from '@/lib/detections';
import { formatBytes, formatDurationSeconds } from '@/lib/format';
import { sanitizeFileName } from '@/lib/file-name';
import { hashAlgorithm, parseScanQuery } from '@/lib/scan-query';
import { normalizeUrl } from '@/lib/validation';
import { isPublicHttpUrl, normalizeScanUrl } from '@/lib/url';
import { deriveVerdict } from '@/server/clients/verdict';
import { InMemoryCacheStore } from '@/server/cache/in-memory-cache-store';
import { InMemoryRateLimiter } from '@/server/rate-limit/in-memory-rate-limiter';
import { RedisClient } from '@/server/redis/redis-client';
import { UpstashCacheStore } from '@/server/redis/upstash-cache-store';
import { UpstashRateLimiter } from '@/server/redis/upstash-rate-limiter';
import { FakeUpstash } from '../helpers/fake-upstash';
import { makeRandom, type SeededRandom } from '../helpers/random';

const SEED = 0x5eedc0de;
const ITERATIONS = 2000;

async function property(
  name: string,
  work: (index: number, random: SeededRandom) => void | Promise<void>,
): Promise<void> {
  const random = makeRandom(SEED);
  for (let index = 0; index < ITERATIONS; index += 1) {
    try {
      await work(index, random);
    } catch (error: unknown) {
      console.error(
        `FUZZ FAILURE seed=${String(SEED)} property=${name} iteration=${String(index)}`,
      );
      throw new Error(
        `fuzz property ${name} failed at iteration ${String(index)} (seed ${String(SEED)})`,
        {
          cause: error,
        },
      );
    }
  }
}

const TEXT_ALPHABET = 'abcXYZ019-.:/?#%[]@ _\t\n\u0000é中😀\\\'"<>&';
const SCHEMES = ['http', 'https', 'HTTP', 'hTTp', 'ftp', 'javascript', 'file', 'gopher', ''];
const HOSTS = [
  'example.com',
  'EXAMPLE.COM.',
  'localhost',
  'LOCALHOST.',
  'foo.localhost',
  'x.internal',
  'x.local',
  '127.0.0.1',
  '2130706433',
  '0177.0.0.1',
  '0x7f.1',
  '127.1',
  '10.0.0.1',
  '172.15.255.255',
  '172.16.0.1',
  '172.32.0.1',
  '192.168.1.1',
  '[::1]',
  '[::]',
  '[::ffff:127.0.0.1]',
  '[fd00::1]',
  '[fe80::1]',
  '8.8.8.8',
  'user:pass@example.com',
  'exämple.com',
];

function randomUrl(random: SeededRandom): string {
  const scheme = random.pick(SCHEMES);
  const host = random.pick(HOSTS);
  const prefix = scheme === '' ? '' : `${scheme}://`;
  const credentials = random.int(5) === 0 ? `${random.text(3, 'ab')}:${random.text(3, 'cd')}@` : '';
  const port = random.int(4) === 0 ? `:${random.pick(['80', '443', '65536', '0'])}` : '';
  const path = random.int(3) === 0 ? `/${random.text(random.int(12), 'ab/%0-9')}` : '';
  const fragment = random.int(4) === 0 ? `#${random.text(4, 'ab')}` : '';
  return `${prefix}${credentials}${host}${port}${path}${fragment}`;
}

describe('seeded fuzz properties', () => {
  it('parseScanQuery never throws and only returns canonical results', async () => {
    await property('parseScanQuery', (_index, random) => {
      const input =
        random.int(2) === 0
          ? randomUrl(random)
          : random.text(Math.min(random.int(4097), 4096), TEXT_ALPHABET);
      expect(input.length).toBeLessThanOrEqual(4096 + 80);
      const result = parseScanQuery(input);
      expect(['url', 'hash', 'invalid']).toContain(result.kind);
      if (result.kind === 'hash') {
        expect(result.hash).toMatch(/^(?:[a-f0-9]{32}|[a-f0-9]{40}|[a-f0-9]{64})$/);
        expect(hashAlgorithm(result.hash)).not.toBeNull();
      }
      if (result.kind === 'url') {
        const parsed = new URL(result.url);
        expect(['http:', 'https:']).toContain(parsed.protocol);
        expect(parsed.username).toBe('');
        expect(parsed.password).toBe('');
        expect(isPublicHttpUrl(result.url)).toBe(true);
        expect(parseScanQuery(result.url)).toEqual(result);
      }
      expect(/\s/.test(JSON.stringify(result))).toBe(false);
    });
  });

  it('the two URL normalizers agree on the whole corpus', async () => {
    await property('normalizeUrl agreement', (_index, random) => {
      const input =
        random.int(2) === 0 ? randomUrl(random) : random.text(random.int(80), TEXT_ALPHABET);
      expect(normalizeUrl(input)).toBe(normalizeScanUrl(input));
    });
  });

  it('rejects private and reserved hosts, accepts public edges', async () => {
    const privateForms = [
      'http://10.0.0.1/',
      'http://172.16.0.1/',
      'http://172.31.255.255/',
      'http://192.168.0.1/',
      'http://127.0.0.1/',
      'http://169.254.1.1/',
      'http://100.64.0.1/',
      'http://0.0.0.0/',
      'http://255.255.255.255/',
      'http://2130706433/',
      'http://0177.0.0.1/',
      'http://0x7f.1/',
      'http://127.1/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::1]/',
      'http://[::]/',
      'http://[fc00::1]/',
      'http://[fe80::1]/',
      'http://LOCALHOST./',
      'http://foo.localhost/',
      'http://x.internal/',
      'http://x.local/',
    ];
    const publicForms = [
      'http://172.15.255.255/',
      'http://172.32.0.1/',
      'http://11.0.0.1/',
      'http://8.8.8.8/',
    ];
    await property('private hosts', (_index, random) => {
      const target = random.pick([...privateForms, ...publicForms]);
      const normalized = normalizeScanUrl(target);
      expect(normalized).not.toBeNull();
      const actual = isPublicHttpUrl(normalized ?? '');
      if (actual === privateForms.includes(target)) {
        console.error(`fuzz target=${target} normalized=${String(normalized)}`);
      }
      expect(actual).toBe(!privateForms.includes(target));
    });
  });

  it('sanitizeFileName stays bounded, clean and idempotent', async () => {
    await property('sanitizeFileName', (_index, random) => {
      const raw = random.text(random.int(180), TEXT_ALPHABET);
      const clean = sanitizeFileName(raw);
      expect(clean.length).toBeGreaterThan(0);
      expect(clean.length).toBeLessThanOrEqual(FILE_NAME_MAX_LENGTH);
      expect(clean).not.toMatch(/[\\/\u0000-\u001f\u007f]/);
      expect(sanitizeFileName(clean)).toBe(clean);
    });
  });

  it('verdicts are monotonic and detection sentences agree with them', async () => {
    await property('verdicts', (_index, random) => {
      const values = [0, 1, 2, 3, 4, 5, random.int(1000)];
      const malicious = random.pick(values);
      const suspicious = random.pick(values);
      const harmless = random.pick(values);
      const undetected = random.pick(values);
      const stats = { malicious, suspicious, harmless, undetected };
      const verdict = deriveVerdict('completed', stats);
      const more = deriveVerdict('completed', { ...stats, malicious: malicious + 1 });
      const rank = { pending: 0, clean: 1, suspicious: 2, malicious: 3 } as const;
      expect(rank[more]).toBeGreaterThanOrEqual(rank[verdict]);
      const total = malicious + suspicious + harmless + undetected;
      expect(verdict === 'clean').toBe(malicious === 0 && suspicious === 0 && total > 0);
      const sentence = describeDetections({ malicious, suspicious, total }, 'URL');
      if (sentence.includes('No engine flagged')) {
        expect(verdict).toBe('clean');
      }
      expect(sentence).not.toMatch(/-\d/);
      expect(total).toBeGreaterThanOrEqual(0);
    });
  });

  it('formatters stay finite and non-negative', async () => {
    const values = [0, 1, 1023, 1024, 4 * 1024 * 1024, 1024 ** 3, Number.MAX_SAFE_INTEGER];
    await property('formatters', (_index, random) => {
      const value = random.pick(values);
      for (const output of [formatBytes(value), formatDurationSeconds(value)]) {
        expect(output).not.toMatch(/NaN|Infinity|-\d/);
        expect(output.length).toBeGreaterThan(0);
      }
    });
  });

  it('rate limiters never allow more than N in a rolling window', async () => {
    const time = { ms: 0 };
    const fake = new FakeUpstash({ now: () => time.ms, token: 'fuzz-token' });
    const client = new RedisClient({
      baseUrl: 'https://fuzz.invalid',
      token: 'fuzz-token',
      fetch: fake.fetch,
    });
    const implementations = [
      new InMemoryRateLimiter({ now: () => time.ms, windowMs: 1000, maxRequests: 3, maxKeys: 100 }),
      new UpstashRateLimiter({
        client,
        token: 'fuzz-token',
        namespace: 'fuzz',
        env: 'local',
        now: () => time.ms,
        windowMs: 1000,
        maxRequests: 3,
      }),
    ];
    for (const limiter of implementations) {
      const allowed: number[] = [];
      await property('limiter', async (_index, random) => {
        if (random.int(4) === 0) {
          time.ms += random.int(1200);
        }
        const result = await limiter.consume('visitor');
        if (result.allowed) {
          allowed.push(time.ms);
        }
        expect(allowed.filter((stamp) => stamp > time.ms - 1000).length).toBeLessThanOrEqual(3);
      });
    }
  });

  it('caches match a simple TTL reference model', async () => {
    const time = { ms: 0 };
    const fake = new FakeUpstash({ now: () => time.ms, token: 'fuzz-token' });
    const client = new RedisClient({
      baseUrl: 'https://fuzz.invalid',
      token: 'fuzz-token',
      fetch: fake.fetch,
    });
    const stores = [
      new InMemoryCacheStore({ now: () => time.ms, maxEntries: 100 }),
      new UpstashCacheStore({ client, namespace: 'fuzz', env: 'local' }),
    ];
    for (const store of stores) {
      const model = new Map<string, { value: unknown; expires: number }>();
      await property('cache', async (index, random) => {
        const key = `k${String(random.int(5))}`;
        if (random.int(4) === 0) {
          time.ms += random.int(1200);
        }
        if (random.int(2) === 0) {
          const value = { n: index };
          const ttl = 1;
          await store.set(key, value, ttl);
          model.set(key, { value, expires: time.ms + ttl * 1000 });
        } else {
          const expected = model.get(key);
          const current = expected && expected.expires > time.ms ? expected.value : undefined;
          expect(await store.get(key)).toEqual(current);
        }
      });
    }
  });
});

vi.mock('@/server/container', () => ({ getConfiguredServerInfrastructure: vi.fn() }));

const mockedInfra = vi.mocked(getConfiguredServerInfrastructure);
const submitUrl = vi
  .fn()
  .mockResolvedValue({ kind: 'queued', analysisId: 'a', pollAfterSeconds: 1 });
const submitFile = vi.fn().mockResolvedValue({
  kind: 'queued',
  analysisId: 'a',
  pollAfterSeconds: 1,
  sha256: 'a'.repeat(64),
});

beforeEach(() => {
  mockedInfra.mockReturnValue({
    ipLimiters: {
      submit: {
        consume: () =>
          Promise.resolve({ allowed: true, limit: 3, remaining: 2, retryAfterSeconds: 0 }),
      },
      upload: {
        consume: () =>
          Promise.resolve({ allowed: true, limit: 2, remaining: 1, retryAfterSeconds: 0 }),
      },
      lookup: {
        consume: () =>
          Promise.resolve({ allowed: true, limit: 10, remaining: 9, retryAfterSeconds: 0 }),
      },
      poll: {
        consume: () =>
          Promise.resolve({ allowed: true, limit: 20, remaining: 19, retryAfterSeconds: 0 }),
      },
    },
    scanService: { submitUrl, submitFile },
  } as never);
  submitUrl.mockClear();
  submitFile.mockClear();
});

describe('route fuzz properties', () => {
  it('random requests never 5xx on invalid input and always carry no-store', async () => {
    await property('routes', async (_index, random) => {
      const body =
        random.int(2) === 0
          ? random.text(random.int(40), TEXT_ALPHABET)
          : JSON.stringify({ url: randomUrl(random) });
      const contentType = random.pick([
        'application/json',
        'text/plain',
        '',
        'multipart/form-data',
        'application/json; charset=utf-8',
      ]);
      const request = new Request('http://localhost/api/urls', {
        method: 'POST',
        headers: { 'content-type': contentType },
        body,
      });
      submitUrl.mockClear();
      const response = await postUrls(request);
      expect(response.status).not.toBe(500);
      expect(response.headers.get('cache-control')).toBe('no-store');
      if (response.status === 400) {
        expect(submitUrl).not.toHaveBeenCalled();
      }
    });

    await property('upload route', async (_index, random) => {
      const length = random.pick([
        '0',
        '-1',
        'NaN',
        '99999999999',
        String(random.int(5 * 1024 * 1024)),
      ]);
      const request = new Request('http://localhost/api/files', {
        method: 'POST',
        headers: {
          'content-type': random.pick(['multipart/form-data; boundary=x', 'application/json']),
          'content-length': length,
        },
        body: random.text(4, 'abcd'),
      });
      submitFile.mockClear();
      const response = await postFiles(request);
      expect(response.status).not.toBe(500);
      expect(response.headers.get('cache-control')).toBe('no-store');
      if (response.status === 400) {
        expect(submitFile).not.toHaveBeenCalled();
      }
    });
  });
});
