import type { Verdict } from '@/types';

export interface VerdictPresentation {
  readonly label: string;
  readonly colorClass: string;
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
