import type { MetadataRoute } from 'next';
import { isIndexable, resolveSiteOrigin } from '@/lib/site-origin';

export default function robots(): MetadataRoute.Robots {
  const origin = resolveSiteOrigin(process.env);
  if (!isIndexable(process.env)) {
    return { rules: [{ userAgent: '*', disallow: '/' }] };
  }
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: '/api/' }],
    sitemap: `${origin}/sitemap.xml`,
  };
}
