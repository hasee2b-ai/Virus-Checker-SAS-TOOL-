import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';
import { privacy } from '@/content/privacy';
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
  return (
    <LegalPage
      title={privacy.title}
      lastUpdated={privacy.lastUpdated}
      sections={privacy.sections}
      contactEmail={site.contactEmail}
    />
  );
}
