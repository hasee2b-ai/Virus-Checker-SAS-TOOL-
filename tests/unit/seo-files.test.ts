import { afterEach, describe, expect, it, vi } from 'vitest';
import robots from '@/app/robots';
import sitemap from '@/app/sitemap';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('sitemap and robots', () => {
  it('lists only the three public pages with absolute URLs', () => {
    vi.stubEnv('SITE_URL', 'https://clearscan.example');
    expect(sitemap()).toEqual([
      { url: 'https://clearscan.example/' },
      { url: 'https://clearscan.example/privacy' },
      { url: 'https://clearscan.example/terms' },
    ]);
  });

  it('allows public pages and blocks /api/ in production', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    vi.stubEnv('SITE_URL', 'https://clearscan.example');
    expect(robots()).toEqual({
      rules: [{ userAgent: '*', allow: '/', disallow: '/api/' }],
      sitemap: 'https://clearscan.example/sitemap.xml',
    });
  });

  it('blocks everything outside production', () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(robots()).toEqual({ rules: [{ userAgent: '*', disallow: '/' }] });
  });
});
