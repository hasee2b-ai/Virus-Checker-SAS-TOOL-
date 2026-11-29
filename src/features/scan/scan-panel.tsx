'use client';

import { Section } from '@/components/section';
import { UrlScanForm } from '@/components/url-scan-form';
import { site } from '@/content/site';
import { ResultsSection } from './results-section';
import { StatusRegion } from './status-region';
import { useScan } from './use-scan';

export function ScanPanel(): React.JSX.Element {
  const { state, submit } = useScan();
  const disabled =
    state.kind === 'submitting' ||
    state.kind === 'scanning' ||
    (state.kind === 'busy' && state.retryAfterSeconds > 0);

  return (
    <>
      <Section id="scan" heading={site.heroHeading} headingLevel="h1" intro={<p>{site.tagline}</p>}>
        <UrlScanForm
          onSubmit={submit}
          disabled={disabled}
          errorMessage={
            state.kind === 'error' && state.error.kind === 'invalid_input'
              ? state.error.message
              : undefined
          }
        />
        <StatusRegion state={state} />
        <p className="mt-4 text-small text-muted">{site.scanNote}</p>
      </Section>
      {state.kind === 'done' ? (
        <ResultsSection
          result={state.result}
          submittedUrl={state.subject.kind === 'url' ? state.subject.url : state.subject.name}
        />
      ) : null}
    </>
  );
}
