import type { MetadataRoute } from 'next';
import { resolveSiteOrigin } from '@/lib/site-origin';

export default function sitemap(): MetadataRoute.Sitemap {
  const origin = resolveSiteOrigin(process.env);
  return ['/', '/privacy', '/terms'].map((path) => ({ url: `${origin}${path}` }));
}
