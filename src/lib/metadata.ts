import type { Metadata } from 'next';
import { site } from '@/content/site';
import { isIndexable, resolveSiteOrigin, type SiteOriginEnv } from './site-origin';

export interface PageMetadataOptions {
  readonly title?: string;
  readonly description?: string;
  readonly path: string;
  readonly env: SiteOriginEnv;
}

export function pageMetadata({ title, description, path, env }: PageMetadataOptions): Metadata {
  const origin = resolveSiteOrigin(env);
  const url = `${origin}${path}`;
  const indexable = isIndexable(env);
  const pageDescription = description ?? site.description;

  return {
    metadataBase: new URL(`${origin}/`),
    title: title ?? site.defaultTitle,
    description: pageDescription,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: site.siteName,
      title: title ?? site.defaultTitle,
      description: pageDescription,
      url,
      locale: 'en_US',
    },
    twitter: {
      card: 'summary_large_image',
      title: title ?? site.defaultTitle,
      description: pageDescription,
    },
    robots: { index: indexable, follow: indexable },
  };
}
