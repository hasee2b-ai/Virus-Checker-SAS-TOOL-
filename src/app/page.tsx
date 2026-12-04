import type { Metadata } from 'next';
import { JsonLd } from '@/components/json-ld';
import { Section } from '@/components/section';
import { SiteFooter } from '@/components/site-footer';
import { SiteHeader } from '@/components/site-header';
import { SkipLink } from '@/components/skip-link';
import { buildFaq } from '@/content/faq';
import { howItWorksSteps } from '@/content/how-it-works';
import { ScanPanel } from '@/features/scan/scan-panel';
import { pageMetadata } from '@/lib/metadata';
import { resolveSiteOrigin } from '@/lib/site-origin';
import { faqPageSchema, webApplicationSchema } from '@/lib/structured-data';
import { isRedisConfigured } from '@/server/config/env';

export function generateMetadata(): Metadata {
  return pageMetadata({ path: '/', env: process.env });
}

export default function Home(): React.JSX.Element {
  const origin = resolveSiteOrigin(process.env);
  const flags = { redisConfigured: isRedisConfigured() };
  const faqItems = buildFaq(flags);

  return (
    <>
      <JsonLd value={webApplicationSchema(origin)} />
      <JsonLd value={faqPageSchema(faqItems)} />
      <SkipLink />
      <SiteHeader />
      <main id="main-content" tabIndex={-1}>
        <ScanPanel />

        <Section id="how-it-works" heading="How it works">
          <ol>
            {howItWorksSteps.map((step, index) => (
              <li
                key={step.id}
                className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 border-b border-divider py-6 first:pt-0 last:border-b-0 md:gap-8"
              >
                <span aria-hidden="true" className="text-mono tabular-nums text-muted">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <div>
                  <h3 className="text-body font-semibold">{step.title}</h3>
                  <p className="mt-2 max-w-[65ch] text-body text-muted">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </Section>

        <Section id="faq" heading="Frequently asked questions">
          <div className="border-t border-divider">
            {faqItems.map((item) => (
              <details key={item.id} className="group border-b border-divider py-4">
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-4 text-body font-semibold after:text-body after:text-accent after:content-['+'] group-open:after:content-['−']">
                  {item.question}
                </summary>
                <p className="mt-3 max-w-[65ch] text-body text-muted">{item.answer}</p>
              </details>
            ))}
          </div>
        </Section>
      </main>
      <SiteFooter />
    </>
  );
}
