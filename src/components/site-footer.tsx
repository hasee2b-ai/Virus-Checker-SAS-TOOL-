import { site } from '@/content/site';
import { Container } from './container';

const linkClass = 'text-accent underline decoration-1 underline-offset-4 hover:text-text';

export function SiteFooter(): React.JSX.Element {
  return (
    <footer className="border-t border-divider">
      <Container>
        <div className="grid gap-4 py-section-sm md:grid-cols-2 md:items-end md:gap-8">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <a href={site.attribution.href} rel="noopener noreferrer" className={linkClass}>
              {site.attribution.label}
            </a>
            <a href="/privacy" className={linkClass}>
              Privacy
            </a>
            <a href="/terms" className={linkClass}>
              Terms
            </a>
          </div>
          <div className="text-small text-muted md:text-right">
            <p>{site.notAffiliated}</p>
            <p className="mt-1">{site.copyright(new Date().getFullYear())}</p>
          </div>
        </div>
      </Container>
    </footer>
  );
}
