import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SiteHeader } from '@/components/site-header';
import { site } from '@/content/site';

describe('SiteHeader', () => {
  it('links the wordmark to the home page with its text as the accessible name', () => {
    render(<SiteHeader />);
    const wordmark = screen.getByRole('link', { name: site.name });
    expect(wordmark).toHaveAttribute('href', '/');
    expect(wordmark).toHaveTextContent(site.name);
  });

  it('links every nav item to a section on the home page', () => {
    render(<SiteHeader />);
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(nav.querySelectorAll('a')).toHaveLength(site.navLinks.length + 1);
    for (const item of site.navLinks) {
      const link = screen.getByRole('link', { name: item.label });
      expect(link).toHaveAttribute('href', item.href);
      expect(item.href).toMatch(/^\/#/);
    }
  });
});
