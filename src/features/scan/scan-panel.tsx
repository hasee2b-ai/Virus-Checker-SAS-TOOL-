'use client';

import { FileDropZone } from '@/components/file-drop-zone';
import { LargeFileNote } from '@/components/large-file-note';
import { Section } from '@/components/section';
import { ScanQueryForm } from '@/components/scan-query-form';
import { scanCopy } from '@/content/scan';
import { site } from '@/content/site';
import { parseScanQuery } from '@/lib/scan-query';
import { ResultsSection } from './results-section';
import { StatusRegion } from './status-region';
import { useScan } from './use-scan';

const NOTE_KINDS = new Set(['idle', 'done', 'error', 'busy', 'hash_not_found']);

const BUSY_KINDS = new Set([
  'submitting',
  'hashing',
  'checking',
  'checking_hash',
  'confirm_upload',
  'uploading',
  'scanning',
]);

export function ScanPanel(): React.JSX.Element {
  const { state, submit, lookupHash, scanFile, confirmUpload, rejectFile, cancel } = useScan();
  const disabled =
    BUSY_KINDS.has(state.kind) || (state.kind === 'busy' && state.retryAfterSeconds > 0);
  const errorMessage =
    state.kind === 'error' && state.error.kind === 'invalid_input'
      ? scanCopy.errors.invalid_input
      : undefined;

  function handleQuery(raw: string): void {
    const parsed = parseScanQuery(raw);
    if (parsed.kind === 'hash') {
      lookupHash(parsed.hash, parsed.algorithm);
    } else if (parsed.kind === 'url') {
      submit(parsed.url);
    }
  }

  function handleCancel(): void {
    cancel();
    document.getElementById('scan-file')?.focus();
  }

  return (
    <>
      <Section id="scan" heading={site.heroHeading} headingLevel="h1" intro={<p>{site.tagline}</p>}>
        <ScanQueryForm onSubmit={handleQuery} disabled={disabled} errorMessage={errorMessage} />
        <div className="mt-6 flex items-center gap-4 border-t border-divider pt-4">
          <span className="text-small text-muted">or</span>
        </div>
        <FileDropZone
          onFile={scanFile}
          onReject={rejectFile}
          disabled={disabled}
          describedBy="scan-file-error"
        />
        {NOTE_KINDS.has(state.kind) ? <LargeFileNote /> : null}
        <StatusRegion state={state} onConfirm={confirmUpload} onCancel={handleCancel} />
        <p className="mt-4 text-small text-muted">{site.scanNote}</p>
      </Section>
      {state.kind === 'done' ? (
        <ResultsSection result={state.result} subject={state.subject} uploaded={state.uploaded} />
      ) : null}
    </>
  );
}
