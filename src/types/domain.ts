/** Domain types. Nothing in here knows about VirusTotal's wire format. */

export type ScanTargetKind = 'file' | 'url';

export type Verdict = 'clean' | 'suspicious' | 'malicious';

/** "pending" is a UI-facing verdict state, never a verdict returned by VT. */
export type VerdictState = Verdict | 'pending';

/** Matches the status values documented for VirusTotal analysis objects. */
export type AnalysisStatus = 'queued' | 'in-progress' | 'completed';

export type EngineCategory =
  | 'malicious'
  | 'suspicious'
  | 'undetected'
  | 'harmless'
  | 'timeout'
  | 'confirmed-timeout'
  | 'failure'
  | 'type-unsupported';

export interface EngineResult {
  readonly engine: string;
  readonly category: EngineCategory;
  readonly result: string | null;
}

export interface FileDetails {
  readonly kind: 'file';
  readonly name: string;
  readonly size: number;
  readonly mimeType: string;
  readonly sha256: string;
  readonly sha1: string | null;
  readonly md5: string | null;
}

export interface UrlDetails {
  readonly kind: 'url';
  readonly url: string;
  readonly finalUrl: string | null;
}

export type ScanDetails = FileDetails | UrlDetails;

export interface ScanResult {
  readonly analysisId: string;
  readonly verdict: Verdict;
  readonly detections: number;
  readonly totalEngines: number;
  readonly engines: readonly EngineResult[];
  readonly details: ScanDetails;
  readonly permalink: string;
}

export interface AnalysisState {
  readonly id: string;
  readonly status: AnalysisStatus;
  readonly result: ScanResult | null;
}

export interface UploadTicket {
  readonly uploadUrl: string;
}
