import { scanCopy } from '@/content/scan';

export function VtUploadLink(): React.JSX.Element {
  return (
    <a
      href={scanCopy.vtUploadHref}
      target="_blank"
      rel="noopener noreferrer"
      className="text-accent underline decoration-1 underline-offset-4 hover:text-text"
    >
      {scanCopy.vtUploadLink}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}
