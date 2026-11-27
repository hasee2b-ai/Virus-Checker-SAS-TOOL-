import { site } from '@/content/site';
import { Container } from './container';

export function SiteFooter(): React.JSX.Element {
  return (
    <footer className="border-t border-divider">
      <Container>
        <div className="grid gap-4 py-section-sm md:grid-cols-2 md:items-end md:gap-8">
          <p className="text-body">
            <a
              href={site.attribution.href}
              rel="noopener noreferrer"
              className="text-accent underline decoration-1 underline-offset-4 hover:text-text"
            >
              {site.attribution.label}
            </a>
          </p>
          <div className="text-small text-muted md:text-right">
            <p>{site.notAffiliated}</p>
            <p className="mt-1">{site.copyright(new Date().getFullYear())}</p>
          </div>
        </div>
      </Container>
    </footer>
  );
}
