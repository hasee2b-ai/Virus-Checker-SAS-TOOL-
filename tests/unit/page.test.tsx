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

  it('renders the VirusTotal attribution without privacy or terms links', () => {
    const { container } = render(<Home />);
    const link = screen.getByRole('link', { name: site.attribution.label });
    expect(link).toHaveAttribute('href', site.attribution.href);
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(container.querySelector('footer a[href="/privacy"]')).toBeNull();
    expect(container.querySelector('footer a[href="/terms"]')).toBeNull();
  });

  it('renders landmarks with accessible labels', () => {
    render(<Home />);
    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    expect(screen.getByRole('contentinfo')).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Main' })).toBeInTheDocument();
  });
});
