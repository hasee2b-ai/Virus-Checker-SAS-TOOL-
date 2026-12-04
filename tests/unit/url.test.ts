import { describe, expect, it } from 'vitest';
import { isPublicHttpUrl, normalizeScanUrl } from '@/lib/url';

describe('normalizeScanUrl', () => {
  it('trims, lowercases the host and strips fragments', () => {
    expect(normalizeScanUrl('  HTTPS://Example.COM/Path?a=1#section  ')).toBe(
      'https://example.com/Path?a=1',
    );
  });

  it.each([
    'ftp://example.com',
    'javascript:alert(1)',
    'https://user:pass@example.com',
    'not a url',
  ])('rejects %s', (value) => {
    expect(normalizeScanUrl(value)).toBeNull();
  });
});

describe('isPublicHttpUrl', () => {
  it.each([
    'https://example.com/',
    'http://8.8.8.8/',
    'https://sub.example.org/path',
    'http://172.15.255.255/',
    'http://172.32.0.1/',
    'http://11.0.0.1/',
  ])('allows %s', (value) => {
    const normalized = normalizeScanUrl(value);
    expect(normalized).not.toBeNull();
    expect(isPublicHttpUrl(normalized ?? '')).toBe(true);
  });

  it.each([
    'http://localhost/',
    'http://foo.localhost/',
    'http://service.internal/',
    'http://127.0.0.1/',
    'http://10.1.2.3/',
    'http://172.16.0.1/',
    'http://192.168.1.1/',
    'http://169.254.169.254/latest/meta-data',
    'http://100.64.0.1/',
    'http://[::1]/',
    'http://[fd00::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://LOCALHOST./',
    'http://2130706433/',
    'http://0177.0.0.1/',
    'http://0x7f.1/',
    'http://127.1/',
    'http://[::]/',
    'http://[fe80::1]/',
  ])('rejects internal target %s', (value) => {
    const normalized = normalizeScanUrl(value);
    expect(normalized).not.toBeNull();
    expect(isPublicHttpUrl(normalized ?? '')).toBe(false);
  });
});
