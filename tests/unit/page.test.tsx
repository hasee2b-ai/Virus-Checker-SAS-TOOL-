import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import Home from '@/app/page';
import { faqItems } from '@/content/faq';
import { howItWorksSteps } from '@/content/how-it-works';
import { site } from '@/content/site';

describe('static page', () => {
  it('has exactly one h1 and SkipLink is the first focusable element', () => {
    const { container } = render(<Home />);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);

    const firstFocusable = container.querySelector(
      'a[href], button:not([disabled]), input:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
    );
    expect(firstFocusable).toHaveAttribute('href', '#main-content');
    expect(firstFocusable).toHaveTextContent('Skip to content');
  });

  it('renders every FAQ item from the data file', () => {
    render(<Home />);
    for (const item of faqItems) {
      expect(screen.getByText(item.question)).toBeInTheDocument();
    }
  });

  it('renders How it works as an ordered list with three items', () => {
    const { container } = render(<Home />);
    const list = container.querySelector('#how-it-works ol');
    expect(list).not.toBeNull();
    expect(list?.children).toHaveLength(howItWorksSteps.length);
  });

  it('renders only the privacy and terms links in the footer', () => {
    const { container } = render(<Home />);
    expect(screen.queryByRole('link', { name: 'Powered by VirusTotal' })).toBeNull();
    expect([...container.querySelectorAll('footer a')].map((link) => link.textContent)).toEqual([
      'Privacy',
      'Terms',
    ]);
  });

  it('closes with the animated, oversized footer wordmark', () => {
    render(<Home />);
    const mark = screen.getByRole('img', { name: site.name.toUpperCase() });
    expect(mark.parentElement).toHaveClass('h-[var(--footer-mark-height)]');
    expect(screen.getByRole('navigation', { name: 'Footer' })).toBeInTheDocument();
  });

  it('keeps the legal notice and copyright above the wordmark', () => {
    render(<Home />);
    expect(screen.getByText(site.notAffiliated)).toBeInTheDocument();
    expect(screen.getByText(site.copyright(new Date().getFullYear()))).toBeInTheDocument();
  });

  it('links to the privacy and terms pages from the footer', () => {
    render(<Home />);
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/privacy');
    expect(screen.getByRole('link', { name: 'Terms' })).toHaveAttribute('href', '/terms');
  });

  it('renders landmarks with accessible labels', () => {
    render(<Home />);
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  });
});
