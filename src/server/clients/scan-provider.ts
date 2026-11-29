import 'server-only';
import type { AnalysisState, ScanResult } from '@/types';

/** Domain-level provider contract; the rest of the app never sees VT JSON. */
export interface ScanProvider {
  /** Rejects with NotFoundError when VT has no cached report. */
  getFileReport(sha256: string): Promise<ScanResult>;
  submitUrl(url: string): Promise<AnalysisState>;
  /** The submitted URL is optional context used to build the report link. */
  getAnalysis(id: string, submittedUrl?: string): Promise<AnalysisState>;
  submitFile(input: { readonly fileName: string; readonly bytes: Uint8Array }): Promise<{
    readonly analysisId: string;
  }>;
}
