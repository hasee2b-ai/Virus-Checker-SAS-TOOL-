import type { Metadata } from 'next';
import { LegalPage } from '@/components/legal-page';
import { site } from '@/content/site';
import { terms } from '@/content/terms';
import { pageMetadata } from '@/lib/metadata';

export function generateMetadata(): Metadata {
  return pageMetadata({
    title: 'Terms of Use',
    description: site.description,
    path: '/terms',
    env: process.env,
  });
}

export default function TermsPage(): React.JSX.Element {
  return (
    <LegalPage
      title={terms.title}
      lastUpdated={terms.lastUpdated}
      sections={terms.sections}
      contactEmail={site.contactEmail}
    />
  );
}
