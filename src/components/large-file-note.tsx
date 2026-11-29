import { VtUploadLink } from './vt-upload-link';
import { scanCopy } from '@/content/scan';

export function LargeFileNote(): React.JSX.Element {
  return (
    <p className="mt-2 text-small text-muted">
      {scanCopy.largeFileNote} <VtUploadLink />
    </p>
  );
}
