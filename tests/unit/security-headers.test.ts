import { describe, expect, it } from 'vitest';
import { buildSecurityHeaders } from '@/lib/security-headers';

describe('buildSecurityHeaders', () => {
  const base = buildSecurityHeaders({ isProduction: false });
  const production = buildSecurityHeaders({ isProduction: true });

  it('sets every required header with the exact value', () => {
    expect(Object.fromEntries(base.map((header) => [header.key, header.value]))).toEqual({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'X-Frame-Options': 'DENY',
    });
    expect(base.some((header) => header.key === 'Content-Security-Policy')).toBe(false);
    expect(
      production.some(
        (header) => header.key === 'Strict-Transport-Security' || header.key === 'X-Powered-By',
      ),
    ).toBe(false);
  });

  it('uses a strict production CSP with no eval, wildcard or remote sources', () => {
    const csp = production.find((header) => header.key === 'Content-Security-Policy')?.value;
    expect(csp).toBe(
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
    );
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('*');
    expect(csp).not.toContain('http:');
    expect(csp).not.toContain('https:');
    for (const directive of [
      "frame-ancestors 'none'",
      "object-src 'none'",
      "base-uri 'self'",
      "connect-src 'self'",
    ]) {
      expect(csp).toContain(directive);
    }
  });

  it('has unique keys in both modes', () => {
    for (const headers of [base, production]) {
      const keys = headers.map((header) => header.key);
      expect(new Set(keys).size).toBe(keys.length);
    }
  });
});
