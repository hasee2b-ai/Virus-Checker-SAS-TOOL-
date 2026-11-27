import type { AnalysisStatus, VerdictState } from '@/types';
import { VERDICT } from '@/lib/constants';

/** Only these four categories count toward the engine total. */
export interface ScanStats {
  readonly harmless: number;
  readonly malicious: number;
  readonly suspicious: number;
  readonly undetected: number;
}

export function countTotalEngines(stats: ScanStats): number {
  return stats.harmless + stats.malicious + stats.suspicious + stats.undetected;
}

/** The single source of verdict logic; an unfinished analysis can never have a verdict. */
export function deriveVerdict(status: AnalysisStatus, stats: ScanStats): VerdictState {
  if (status !== 'completed') {
    return 'pending';
  }
  if (countTotalEngines(stats) === 0) {
    return 'clean';
  }
  if (stats.malicious >= VERDICT.maliciousThreshold) {
    return 'malicious';
  }
  if (stats.malicious > 0 || stats.suspicious > 0) {
    return 'suspicious';
  }
  return 'clean';
}
