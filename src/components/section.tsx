import type { ReactNode, Ref } from 'react';
import { Container } from './container';

export interface SectionProps {
  readonly id: string;
  readonly heading: string;
  readonly headingLevel?: 'h1' | 'h2';
  readonly intro?: ReactNode;
  readonly headingRef?: Ref<HTMLHeadingElement>;
  readonly children: ReactNode;
}

export function Section({
  id,
  heading,
  headingLevel = 'h2',
  intro,
  headingRef,
  children,
}: SectionProps): React.JSX.Element {
  const isHero = headingLevel === 'h1';
  const Heading = headingLevel;

  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="border-t border-divider py-section-sm md:py-section"
    >
      <Container>
        <div
          className={
            isHero
              ? 'grid gap-row md:grid-cols-[minmax(0,26rem)_minmax(0,1fr)] md:gap-16'
              : 'grid gap-row md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] md:gap-16'
          }
        >
          <div className="min-w-0">
            <Heading
              ref={headingRef}
              tabIndex={headingRef ? -1 : undefined}
              id={`${id}-heading`}
              className={`${
                isHero
                  ? 'text-display font-semibold leading-[1.05] tracking-[-0.03em]'
                  : 'text-h2 font-semibold leading-tight tracking-[-0.01em]'
              } ${headingRef ? 'w-fit' : ''}`}
            >
              {heading}
            </Heading>
            {intro ? <div className="mt-6 max-w-[32ch] text-body text-muted">{intro}</div> : null}
          </div>
          <div className="min-w-0">{children}</div>
        </div>
      </Container>
    </section>
  );
}
