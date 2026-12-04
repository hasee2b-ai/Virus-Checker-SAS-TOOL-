import { describe, expect, it } from 'vitest';
import { ENGINE_CATEGORIES, ENGINE_RESULT_LABELS, VERDICT } from '@/lib/constants';
import { describeDetections } from '@/lib/detections';
import { deriveVerdict } from '@/server/clients/verdict';

const cases: ReadonlyArray<readonly [number, number, number, string]> = [
  [2, 1, 70, '2 of 70 engines flagged this URL as malicious and 1 as suspicious.'],
  [3, 0, 70, '3 of 70 engines flagged this URL as malicious.'],
  [0, 2, 70, '0 of 70 engines flagged this URL as malicious, and 2 flagged it as suspicious.'],
  [0, 0, 70, 'No engine flagged this URL (70 checked).'],
];

describe('describeDetections', () => {
  it('does not claim an engine finding when no engines reported', () => {
    expect(describeDetections({ malicious: 0, suspicious: 0, total: 0 }, 'file')).toBe(
      'No engines reported for this file yet.',
    );
  });

  it.each(cases)('describes m=%i s=%i t=%i', (malicious, suspicious, total, expected) => {
    expect(describeDetections({ malicious, suspicious, total }, 'URL')).toBe(expected);
  });

  it('uses the file subject when asked', () => {
    expect(describeDetections({ malicious: 1, suspicious: 0, total: 10 }, 'file')).toBe(
      '1 of 10 engines flagged this file as malicious.',
    );
  });

  it('stays consistent with deriveVerdict across a 6x6 grid', () => {
    for (let malicious = 0; malicious <= 5; malicious += 1) {
      for (let suspicious = 0; suspicious <= 5; suspicious += 1) {
        const verdict = deriveVerdict('completed', {
          malicious,
          suspicious,
          harmless: 10,
          undetected: 5,
        });
        const sentence = describeDetections(
          { malicious, suspicious, total: malicious + suspicious + 15 },
          'URL',
        );

        if (verdict === 'clean') {
          expect(sentence).toContain('No engine flagged');
        } else {
          expect(sentence).not.toContain('No engine flagged');
          expect(sentence).toMatch(/[1-9]/);
        }
      }
    }
    expect(VERDICT.maliciousThreshold).toBe(3);
  });

  it('has an exhaustive label for every engine category', () => {
    expect(Object.keys(ENGINE_RESULT_LABELS).sort()).toEqual([...ENGINE_CATEGORIES].sort());
    expect(ENGINE_RESULT_LABELS).toMatchObject({
      malicious: 'Malicious',
      suspicious: 'Suspicious',
      harmless: 'Clean',
      undetected: 'Not detected',
      timeout: 'Timed out',
      'confirmed-timeout': 'Timed out',
      failure: 'Failed',
      'type-unsupported': 'Not supported',
    });
  });
});
