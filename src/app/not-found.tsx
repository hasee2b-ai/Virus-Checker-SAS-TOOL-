import type { Metadata } from 'next';
import Link from 'next/link';
import { Section } from '@/components/section';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { SkipLink } from '@/components/skip-link';

export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false, follow: false },
};

export default function NotFound(): React.JSX.Element {
  return (
    <>
      <SkipLink />
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <Section id="not-found" heading="Page not found" headingLevel="h1">
          <p className="text-body">
            That page does not exist.{' '}
            <Link href="/" className="text-accent underline">
              Return home
            </Link>
            .
          </p>
        </Section>
      </main>
      <SiteFooter />
    </>
  );
}
