import { describe, expect, it } from 'vitest';
import { site } from '@/content/site';

describe('site navigation content', () => {
  it('uses root-relative hrefs only, never bare hashes', () => {
    expect(site.navLinks.length).toBeGreaterThan(0);
    for (const link of site.navLinks) {
      expect(link.href.startsWith('#'), `${link.label} must not be hash-only`).toBe(false);
      expect(link.href === '/' || link.href.startsWith('/'), link.href).toBe(true);
    }
    expect(site.navLinks.map((link) => link.href)).toEqual(['/#how-it-works', '/#faq']);
  });

  it('owns the back-to-home copy', () => {
    expect(site.backToHome).toBe('Back to home');
  });
});
