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
  /** Null on a cold instance: VT analysis objects do not carry the submitted URL. */
  readonly url: string | null;
  readonly finalUrl: string | null;
}

export type ScanDetails = FileDetails | UrlDetails;

/** Cached context stored by analysis id so polling never needs a client hint. */
export interface FileAnalysisContext {
  readonly kind: 'file';
  readonly sha256: string;
}

export interface ScanResult {
  readonly analysisId: string;
  readonly verdict: Verdict;
  readonly detections: number;
  readonly suspiciousCount: number;
  readonly totalEngines: number;
  readonly engines: readonly EngineResult[];
  readonly details: ScanDetails;
  /** Null when no trustworthy report identifier is available. */
  readonly permalink: string | null;
}

export interface AnalysisState {
  readonly id: string;
  readonly status: AnalysisStatus;
  readonly result: ScanResult | null;
}
