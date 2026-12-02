import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LegalPage } from '@/components/legal-page';
import { privacy } from '@/content/privacy';
import { site } from '@/content/site';
import { terms } from '@/content/terms';

describe('legal pages', () => {
  it.each([
    ['privacy', privacy.title, privacy.lastUpdated, privacy.sections],
    ['terms', terms.title, terms.lastUpdated, terms.sections],
  ] as const)(
    '%s has one h1, ordered h2s and the shared last-updated date',
    (_name, title, date, sections) => {
      render(<LegalPage title={title} lastUpdated={date} sections={sections} />);

      expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
      expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(title);
      expect(screen.getByText(`Last updated: ${date}`)).toBeInTheDocument();
      const headings = screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent);
      expect(headings).toEqual(sections.map((section) => section.heading));
    },
  );

  it('renders the back-to-home link last in main content, just before the footer', () => {
    const { container } = render(
      <LegalPage
        title={privacy.title}
        lastUpdated={privacy.lastUpdated}
        sections={privacy.sections}
      />,
    );
    const main = container.querySelector('main');
    const back = Array.from(main?.querySelectorAll('a') ?? []).at(-1);
    const heading = main?.querySelector('h1');
    expect(back).toHaveAttribute('href', '/');
    expect(back).toHaveTextContent(site.backToHome);
    expect(back).toHaveClass('min-h-11');
    expect(
      heading && back && heading.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(main?.nextElementSibling?.tagName).toBe('FOOTER');
  });

  it('renders external links with rel="noopener noreferrer"', () => {
    const { container } = render(
      <LegalPage
        title={privacy.title}
        lastUpdated={privacy.lastUpdated}
        sections={privacy.sections}
      />,
    );
    const external = [...container.querySelectorAll('a[href^="https://"]')];
    expect(external.length).toBeGreaterThan(0);
    for (const link of external) {
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    }
  });

  it('links only to the verified VirusTotal website and states logging accurately', () => {
    const { container } = render(
      <LegalPage
        title={privacy.title}
        lastUpdated={privacy.lastUpdated}
        sections={privacy.sections}
      />,
    );
    const main = container.querySelector('main');
    expect(main?.querySelectorAll('a[href^="https://"]')).toHaveLength(1);
    expect(main?.querySelector('a[href^="https://"]')).toHaveAttribute(
      'href',
      'https://www.virustotal.com',
    );
    expect(container).toHaveTextContent(
      'VirusTotal’s own terms and privacy notice are on its website.',
    );
    expect(container).toHaveTextContent('may log each request, including your IP address');
    expect(container).toHaveTextContent('which for a hash or file lookup contains the hash');
    expect(container).toHaveTextContent('Our own application error logs contain only');
  });

  it('shows the Contact section only when an email is provided', () => {
    const { rerender } = render(
      <LegalPage
        title={privacy.title}
        lastUpdated={privacy.lastUpdated}
        sections={privacy.sections}
      />,
    );
    expect(screen.queryByRole('heading', { name: 'Contact' })).not.toBeInTheDocument();

    rerender(
      <LegalPage
        title={privacy.title}
        lastUpdated={privacy.lastUpdated}
        sections={privacy.sections}
        contactEmail="hello@example.com"
      />,
    );
    expect(screen.getByRole('heading', { name: 'Contact' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'hello@example.com' })).toHaveAttribute(
      'href',
      'mailto:hello@example.com',
    );
  });

  it('changes the stated numbers when a shared constant is mocked', async () => {
    vi.resetModules();
    vi.doMock('@/lib/constants', async () => {
      const actual = await vi.importActual<Record<string, unknown>>('@/lib/constants');
      return { ...actual, UPLOAD_MAX_BYTES: 999, HASH_MAX_BYTES: 777 };
    });
    try {
      const fresh = await import('@/content/privacy');
      const text = fresh.privacy.sections.map((section) => section.paragraphs.join(' ')).join(' ');
      expect(text).toContain('999 B');
      expect(text).toContain('777 B');
    } finally {
      vi.resetModules();
    }
  });
});
