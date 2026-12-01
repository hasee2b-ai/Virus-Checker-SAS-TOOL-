export interface JsonLdProps {
  readonly value: unknown;
}

/** Server component: all '<' characters are escaped before embedding. */
export function JsonLd({ value }: JsonLdProps): React.JSX.Element {
  const json = JSON.stringify(value).replace(/</g, '\\u003c');
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />;
}
