'use client';

import { useEffect, useRef } from 'react';
import { Section } from '@/components/section';
import type { ScanResult } from '@/types';
import { ResultsView } from './results-view';

export interface ResultsSectionProps {
  readonly result: ScanResult;
  readonly submittedUrl: string;
}

export function ResultsSection({ result, submittedUrl }: ResultsSectionProps): React.JSX.Element {
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const heading = headingRef.current;
    if (!heading) {
      return;
    }
    heading.focus();
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    heading.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  }, []);

  return (
    <Section
      id="results"
      heading="Scan result"
      headingLevel="h2"
      headingRef={headingRef}
      intro={<p>The verdict and details for your submission.</p>}
    >
      <ResultsView result={result} submittedUrl={submittedUrl} />
    </Section>
  );
}
