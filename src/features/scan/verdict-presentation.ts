import { ENGINE_RESULT_LABELS, REDUNDANT_ENGINE_RESULTS } from '@/lib/constants';
import type { EngineResult, Verdict } from '@/types';

export interface VerdictPresentation {
  readonly label: string;
  readonly colorClass: string;
}

/** One normalized label, with the engine's own text only when it adds information. */
export function describeEngineResult(engine: EngineResult): string {
  const label = ENGINE_RESULT_LABELS[engine.category];
  const raw = engine.result?.trim() ?? '';
  if (raw === '' || (REDUNDANT_ENGINE_RESULTS as readonly string[]).includes(raw.toLowerCase())) {
    return label;
  }
  return `${label} · ${raw}`;
}

export function presentVerdict(verdict: Verdict): VerdictPresentation {
  switch (verdict) {
    case 'clean':
      return { label: 'Clean', colorClass: 'text-clean' };
    case 'suspicious':
      return { label: 'Suspicious', colorClass: 'text-suspicious' };
    case 'malicious':
      return { label: 'Malicious', colorClass: 'text-malicious' };
  }
}
