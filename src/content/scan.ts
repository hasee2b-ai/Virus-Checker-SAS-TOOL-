import { HASH_MAX_BYTES, UPLOAD_MAX_BYTES, VIRUSTOTAL_UPLOAD_URL } from '@/lib/constants';
import { formatBytes } from '@/lib/format';

export const scanCopy = {
  submitting: 'Submitting...',
  scanning: 'Scanning. This can take longer when the service is busy.',
  hashing: (name: string): string => `Reading ${name}...`,
  checking: 'Checking VirusTotal for an existing report...',
  hashNotFound:
    'VirusTotal has no report for this hash. That does not mean the file is safe. If you have the file, you can check it with the file chooser.',
  uploading: (name: string): string => `Sending ${name} to VirusTotal...`,
  busy: (seconds: number): string =>
    `The service is busy. You can try again in ${String(seconds)} seconds.`,
  busyDone: 'You can try again now.',
  confirmTitle: (name: string, size: number): string =>
    `VirusTotal has no report for ${name} (${formatBytes(size)}).`,
  confirmBody:
    'To scan it, this site sends the file to VirusTotal, which may share it with its security partners. We don’t store it. Don’t upload files that contain private or confidential data.',
  uploadAction: 'Upload and scan',
  cancel: 'Cancel',
  checkAFile: 'Check a file',
  chooseFile: 'Choose a file',
  dropToCheck: 'Drop to check',
  orDrop: 'or drop it here',
  largeFileNote: `Files over ${formatBytes(UPLOAD_MAX_BYTES)} can't be uploaded here.`,
  vtUploadLink: 'Scan a large file on VirusTotal',
  vtUploadHref: VIRUSTOTAL_UPLOAD_URL,
  tooLarge: (name: string): string =>
    `VirusTotal has no report for ${name}, and the file is over ${formatBytes(
      UPLOAD_MAX_BYTES,
    )}, so it can't be uploaded here. You can scan it on VirusTotal directly; you'll choose the file again there.`,
  foundByHash: 'Found by this file’s SHA-256 fingerprint. The file was not uploaded.',
  foundByHashLookup: 'Found by hash lookup. No file was involved.',
  uploadedForScan: 'This file was uploaded to VirusTotal for this scan.',
  errors: {
    invalid_input: 'Please check what you submitted and try again.',
    busy: 'The service is busy. Please try again shortly.',
    unavailable: 'The scan service is unavailable. Please try again later.',
    quota: 'The shared daily scan allowance is exhausted. Please try again later.',
    unknown: 'Something went wrong. Please try again.',
    timeout: 'This scan is taking longer than expected.',
    too_large: `That file is too large to check here (limit ${formatBytes(HASH_MAX_BYTES)}).`,
    empty: 'That file is empty.',
    multiple: 'Please choose one file.',
    folder: 'Please choose a file, not a folder.',
    unreadable: 'That file couldn’t be read. Try choosing it again.',
  },
} as const;

export type ScanErrorKind = keyof typeof scanCopy.errors;
