import { site } from '@/content/site';
import { Container } from './container';
import { TechText } from './tech-text';

const linkClass = 'text-accent underline decoration-1 underline-offset-4 hover:text-text';

export function SiteFooter(): React.JSX.Element {
  return (
    <footer className="overflow-hidden border-t border-divider">
      <Container>
        <div className="flex flex-col gap-6 pb-10 pt-section-sm md:flex-row md:items-start md:justify-between md:gap-8 md:pt-section">
          <nav aria-label="Footer" className="flex flex-wrap gap-x-4 gap-y-2">
            <a href="/privacy" className={linkClass}>
              Privacy
            </a>
            <a href="/terms" className={linkClass}>
              Terms
            </a>
          </nav>
          <div className="text-small text-muted md:text-right">
            <p>{site.notAffiliated}</p>
            <p className="mt-1">{site.copyright(new Date().getFullYear())}</p>
          </div>
        </div>
      </Container>
      <div className="-mt-8 h-[var(--footer-mark-height)] w-full overflow-hidden md:-mt-14">
        <TechText
          text={site.name.toUpperCase()}
          fontWeight={600}
          fontSize={480}
          reveal="letter"
          dashLength={4}
          dashGap={2}
          specks={15}
          intro="none"
          introDuration={2}
          clickKick
          guides={false}
          className="text-text"
        />
      </div>
    </footer>
  );
}
