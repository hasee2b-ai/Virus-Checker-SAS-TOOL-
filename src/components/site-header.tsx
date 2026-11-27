import { site } from '@/content/site';
import { Container } from './container';

export function SiteHeader(): React.JSX.Element {
  return (
    <header className="border-b border-divider">
      <Container>
        <nav
          aria-label="Main"
          className="flex min-h-16 items-center justify-between gap-4 whitespace-nowrap"
        >
          <a href="#scan" className="inline-flex min-h-11 items-center text-body font-semibold">
            {site.name}
          </a>
          <ul className="flex items-center gap-4 md:gap-8">
            {site.navLinks.map((link) => (
              <li key={link.href}>
                <a
                  href={link.href}
                  className="inline-flex min-h-11 items-center text-small text-muted hover:text-accent"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
    </header>
  );
}
