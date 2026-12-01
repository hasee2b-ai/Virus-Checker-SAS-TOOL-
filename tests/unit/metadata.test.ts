import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/font/google', () => ({
  IBM_Plex_Sans: () => ({ variable: 'sans' }),
  IBM_Plex_Mono: () => ({ variable: 'mono' }),
}));

import { generateMetadata as layoutMetadata } from '@/app/layout';
import { generateMetadata as homeMetadata } from '@/app/page';
import { generateMetadata as privacyMetadata } from '@/app/privacy/page';
import { generateMetadata as termsMetadata } from '@/app/terms/page';
import { site } from '@/content/site';

const ORIGIN = 'https://clearscan.example';

afterEach(() => {
  vi.unstubAllEnvs();
});

function productionEnv(): void {
  vi.stubEnv('VERCEL_ENV', 'production');
  vi.stubEnv('SITE_URL', 'https://clearscan.example');
}

describe('metadata', () => {
  it('uses a short default title and template', () => {
    const metadata = layoutMetadata();
    expect(metadata.title).toEqual({
      default: site.defaultTitle,
      template: site.titleTemplate,
    });
    expect(site.defaultTitle.length).toBeLessThanOrEqual(60);
    expect(site.titleTemplate).toBe('%s | Clearscan');
    expect((site.defaultTitle + site.titleTemplate.replace('%s', '')).length).toBeLessThanOrEqual(
      60,
    );
    expect(site.description.length).toBeGreaterThanOrEqual(70);
    expect(site.description.length).toBeLessThanOrEqual(160);
  });

  it.each([
    ['home', homeMetadata, '/'],
    ['privacy', privacyMetadata, '/privacy'],
    ['terms', termsMetadata, '/terms'],
  ])('%s has absolute canonical, OG and Twitter fields', (_label, generate, path) => {
    productionEnv();
    const metadata = generate();

    expect(metadata.metadataBase).toEqual(new URL('https://clearscan.example/'));
    expect(metadata.alternates?.canonical).toBe(path);
    expect(metadata.openGraph).toMatchObject({
      type: 'website',
      siteName: 'Clearscan',
      url: `https://clearscan.example${path}`,
      locale: 'en_US',
    });
    expect(metadata.openGraph).toMatchObject({
      images: [{ url: `${ORIGIN}/opengraph-image`, width: 1200, height: 630 }],
    });
    expect(metadata.twitter).toMatchObject({
      card: 'summary_large_image',
      images: [`${ORIGIN}/twitter-image`],
    });
    expect(metadata.robots).toEqual({ index: true, follow: true });
  });

  it('uses noindex outside production', () => {
    vi.stubEnv('VERCEL_ENV', 'preview');
    const metadata = homeMetadata();
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
