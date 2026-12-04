import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';
import { buildPrivacy } from '@/content/privacy';
import { isRedisConfigured } from '@/server/config/env';
import { site } from '@/content/site';
import { pageMetadata } from '@/lib/metadata';

export function generateMetadata(): Metadata {
  return pageMetadata({
    title: 'Privacy Policy',
    description: site.description,
    path: '/privacy',
    env: process.env,
  });
}

export default function PrivacyPage(): React.JSX.Element {
  const content = buildPrivacy({ redisConfigured: isRedisConfigured() });
  return (
    <LegalPage
      title={content.title}
      lastUpdated={content.lastUpdated}
      sections={content.sections}
      contactEmail={site.contactEmail}
    />
  );
}
