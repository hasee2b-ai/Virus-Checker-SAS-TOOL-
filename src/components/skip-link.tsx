export function SkipLink(): React.JSX.Element {
  return (
    <a
      href="#main-content"
      className="sr-only focus:not-sr-only focus:absolute focus:left-gutter focus:top-2 focus:z-50 focus:bg-background focus:px-3 focus:py-2 focus:text-small focus:text-accent"
    >
      Skip to content
    </a>
  );
}
