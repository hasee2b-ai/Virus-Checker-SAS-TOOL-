import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({ props: [] as Array<Record<string, unknown>> }));

vi.mock('@/components/tech-text', () => ({
  TechText: (props: Record<string, unknown>): React.JSX.Element => {
    hoisted.props.push(props);
    return <div role="img" aria-label={String(props.text)} />;
  },
}));

import { SiteFooter } from '@/components/site-footer';
import { site } from '@/content/site';

describe('footer wordmark', () => {
  it('renders the supplied TechText demo with CLEARSCAN and its signature effects enabled', () => {
    hoisted.props.length = 0;
    render(<SiteFooter />);

    expect(hoisted.props).toHaveLength(1);
    const props = hoisted.props[0];
    expect(props?.text).toBe(site.name.toUpperCase());
    expect(props?.fontWeight).toBe(600);
    expect(props?.reveal).toBe('letter');
    expect(props?.dashLength).toBe(4);
    expect(props?.dashGap).toBe(2);
    expect(props?.specks).toBe(15);
    expect(props?.intro).toBe('none');
    expect(props?.introDuration).toBe(2);
    expect(props?.clickKick).toBe(true);
    expect(props?.guides).toBe(false);

    // The supplied component's defaults must stay on: selection frame, labels,
    // dragging, idle sweep and centering are what make the demo complete.
    expect(props).not.toHaveProperty('selection');
    expect(props).not.toHaveProperty('labels');
    expect(props).not.toHaveProperty('draggable');
    expect(props).not.toHaveProperty('sweep');
    expect(props).not.toHaveProperty('align');
    expect(props).not.toHaveProperty('verticalAlign');
    expect(props).not.toHaveProperty('fit');

    expect(screen.getByRole('img', { name: 'CLEARSCAN' })).toBeInTheDocument();
  });

  it('keeps the legal content above the wordmark', () => {
    render(<SiteFooter />);

    expect(screen.getByRole('navigation', { name: 'Footer' })).toBeInTheDocument();
    expect(screen.getByText(site.notAffiliated)).toBeInTheDocument();
    expect(screen.getByText(site.copyright(new Date().getFullYear()))).toBeInTheDocument();
  });
});
