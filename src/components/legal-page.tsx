import Link from 'next/link';
import { site } from '@/content/site';
import { Container } from './container';
import { SiteFooter } from './site-footer';
import { SiteHeader } from './site-header';
import { SkipLink } from './skip-link';
import { Section } from './section';
import type { LegalSection } from '@/content/privacy';

export interface LegalPageProps {
  readonly title: string;
  readonly lastUpdated: string;
  readonly sections: readonly LegalSection[];
  readonly contactEmail?: string | null;
}

export function LegalPage({
  title,
  lastUpdated,
  sections,
  contactEmail = null,
}: LegalPageProps): React.JSX.Element {
  return (
    <>
      <SkipLink />
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <Section id="legal" heading={title} headingLevel="h1">
          <p className="text-small text-muted">Last updated: {lastUpdated}</p>
          {sections.map((section) => (
            <section key={section.id} className="mt-10" aria-labelledby={`${section.id}-heading`}>
              <h2 id={`${section.id}-heading`} className="text-h2 font-semibold">
                {section.heading}
              </h2>
              <div className="mt-3 max-w-[65ch]">
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph} className="mt-3 text-body text-muted">
                    {paragraph}
                  </p>
                ))}
                {section.links?.length ? (
                  <p className="mt-3 text-body">
                    {section.links.map((link, index) => (
                      <span key={link.href}>
                        {index > 0 ? ' ' : null}
                        <a
                          href={link.href}
                          rel="noopener noreferrer"
                          className="text-accent underline decoration-1 underline-offset-4 hover:text-text"
                        >
                          {link.label}
                        </a>
                      </span>
                    ))}
                  </p>
                ) : null}
              </div>
            </section>
          ))}
          {contactEmail !== null ? (
            <section className="mt-10" aria-labelledby="contact-heading">
              <h2 id="contact-heading" className="text-h2 font-semibold">
                Contact
              </h2>
              <p className="mt-3 text-body">
                <a href={`mailto:${contactEmail}`} className="text-accent underline">
                  {contactEmail}
                </a>
              </p>
            </section>
          ) : null}
        </Section>
        <Container>
          <Link
            href="/"
            className="inline-flex min-h-11 items-center py-2 text-body text-accent underline decoration-1 underline-offset-4 hover:text-text"
          >
            {site.backToHome}
          </Link>
        </Container>
      </main>
      <SiteFooter />
    </>
  );
}
