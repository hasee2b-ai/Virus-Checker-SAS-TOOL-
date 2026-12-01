import { afterEach, describe, expect, it, vi } from 'vitest';
import { isIndexable, resolveSiteOrigin, type SiteOriginEnv } from '@/lib/site-origin';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const cases: ReadonlyArray<readonly [string, SiteOriginEnv, string]> = [
  ['unset', {}, 'http://localhost:3000'],
  ['valid', { SITE_URL: 'https://clearscan.example' }, 'https://clearscan.example'],
  ['trailing slash', { SITE_URL: 'https://clearscan.example/' }, 'https://clearscan.example'],
  ['path included', { SITE_URL: 'https://clearscan.example/app' }, 'http://localhost:3000'],
  ['query included', { SITE_URL: 'https://clearscan.example/?a=1' }, 'http://localhost:3000'],
  ['invalid scheme', { SITE_URL: 'ftp://clearscan.example' }, 'http://localhost:3000'],
  ['not a url', { SITE_URL: 'nope' }, 'http://localhost:3000'],
  [
    'vercel production url',
    { VERCEL_PROJECT_PRODUCTION_URL: 'clearscan.vercel.app' },
    'https://clearscan.vercel.app',
  ],
  [
    'site url wins over vercel',
    { SITE_URL: 'https://clearscan.example', VERCEL_PROJECT_PRODUCTION_URL: 'x.vercel.app' },
    'https://clearscan.example',
  ],
];

describe('resolveSiteOrigin', () => {
  it.each(cases)('%s', (_label, env, expected) => {
    expect(resolveSiteOrigin(env)).toBe(expected);
  });

  it('warns with the variable name only for an invalid SITE_URL', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    resolveSiteOrigin({ SITE_URL: 'https://secret-user:secret-pass@clearscan.example/path' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toContain('SITE_URL');
    expect(warn.mock.calls[0]?.[0]).not.toContain('secret');
  });
});

describe('isIndexable', () => {
  it.each([
    ['production', 'production', true],
    ['preview', 'preview', false],
    ['development', 'development', false],
    ['unset', undefined, false],
  ] as ReadonlyArray<readonly [string, string | undefined, boolean]>)(
    '%s',
    (_label, value, expected) => {
      if (value === undefined) {
        vi.stubEnv('VERCEL_ENV', '');
      } else {
        vi.stubEnv('VERCEL_ENV', value);
      }
      expect(isIndexable(process.env)).toBe(expected);
    },
  );
});
