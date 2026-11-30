import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ResultsView } from '@/features/scan/results-view';
import { ResultsSection } from '@/features/scan/results-section';
import type { ScanResult } from '@/types';
import type { ScanSubject } from '@/features/scan/scan-machine';

const urlSubject: ScanSubject = { kind: 'url', url: 'https://example.com/page' };
const fileSubject: ScanSubject = {
  kind: 'file',
  name: 'local-name.txt',
  size: 2048,
  sha256: 'a'.repeat(64),
};

function engine(
  name: string,
  category: 'malicious' | 'suspicious' | 'harmless',
  result: string | null = null,
) {
  return { engine: name, category, result };
}

function makeResult(overrides: Partial<ScanResult> = {}): ScanResult {
  return {
    analysisId: 'analysis-1',
    verdict: 'clean',
    detections: 0,
    suspiciousCount: 0,
    totalEngines: 3,
    engines: [engine('Avast', 'harmless'), engine('ClamAV', 'harmless')],
    details: {
      kind: 'url',
      url: 'https://example.com/page',
      finalUrl: 'https://example.com/final',
    },
    permalink: 'https://www.virustotal.com/gui/url/hash/detection',
    ...overrides,
  };
}

describe('ResultsView', () => {
  const verdictCases: ReadonlyArray<
    readonly [ScanResult['verdict'], string, number, number, string, string]
  > = [
    [
      'clean',
      'Clean',
      0,
      0,
      'No engine flagged this URL (3 checked).',
      'A clean result is not a guarantee of safety.',
    ],
    [
      'suspicious',
      'Suspicious',
      0,
      1,
      '0 of 3 engines flagged this URL as malicious, and 1 flagged it as suspicious.',
      'Be careful with this URL. The full report has the details.',
    ],
    [
      'malicious',
      'Malicious',
      2,
      0,
      '2 of 3 engines flagged this URL as malicious.',
      'Be careful with this URL. The full report has the details.',
    ],
  ];

  it.each(verdictCases)(
    'renders the %s verdict, count and note',
    (verdict, label, malicious, suspicious, sentence, note) => {
      render(
        <ResultsView
          result={makeResult({ verdict, detections: malicious, suspiciousCount: suspicious })}
          subject={urlSubject}
          uploaded={false}
        />,
      );
      expect(screen.getAllByText(label, { exact: true }).length).toBeGreaterThan(0);
      expect(screen.getByText(sentence)).toBeInTheDocument();
      expect(screen.getByText(note, { exact: false })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'How verdicts work' })).toHaveAttribute(
        'href',
        '#faq',
      );
    },
  );

  it('uses the file subject in the sentence and verdict note', () => {
    render(
      <ResultsView
        result={makeResult({
          verdict: 'malicious',
          detections: 1,
          details: {
            kind: 'file',
            name: 'server-name.txt',
            size: 2048,
            mimeType: 'text/plain',
            sha256: fileSubject.sha256,
            sha1: null,
            md5: null,
          },
        })}
        subject={fileSubject}
        uploaded
      />,
    );
    expect(screen.getByText('1 of 3 engines flagged this file as malicious.')).toBeInTheDocument();
    expect(screen.getByText('Be careful with this file.', { exact: false })).toBeInTheDocument();
    expect(screen.getByText('File name')).toBeInTheDocument();
    expect(screen.getByText('server-name.txt')).toBeInTheDocument();
    expect(screen.getByText('2 KB')).toBeInTheDocument();
    expect(screen.getByText(fileSubject.sha256)).toHaveClass('break-all', 'font-mono');
    expect(
      screen.getByText('This file was uploaded to VirusTotal for this scan.'),
    ).toBeInTheDocument();
  });

  it('shows the hash-lookup origin line and hides null rows', () => {
    render(
      <ResultsView
        result={makeResult({
          details: { kind: 'url', url: null, finalUrl: null },
          permalink: null,
        })}
        subject={urlSubject}
        uploaded={false}
      />,
    );
    expect(screen.getByText('https://example.com/page')).toBeInTheDocument();
    expect(screen.queryByText('Final URL')).not.toBeInTheDocument();
    expect(screen.queryByText('Full report')).not.toBeInTheDocument();
  });

  it.each([
    [{ kind: 'url', url: 'https://example.com/' } as const, 'URL'],
    [
      {
        kind: 'file',
        name: 'sample.txt',
        size: 12,
        sha256: 'a'.repeat(64),
      } as const,
      'file',
    ],
    [{ kind: 'hash', hash: 'a'.repeat(64), algorithm: 'sha256' } as const, 'file'],
  ])('shows the headline-score note only for suspicious-only %s results', (subject, word) => {
    const suspicious = makeResult({
      verdict: 'suspicious',
      detections: 0,
      suspiciousCount: 3,
      permalink: null,
    });
    const { rerender } = render(
      <ResultsView result={suspicious} subject={subject} uploaded={false} />,
    );
    expect(
      screen.getByText(
        `VirusTotal's headline score counts only malicious detections, so its report may show 0 for this ${word}.`,
      ),
    ).toBeInTheDocument();

    rerender(
      <ResultsView
        result={{ ...suspicious, verdict: 'clean', suspiciousCount: 0 }}
        subject={subject}
        uploaded={false}
      />,
    );
    expect(screen.queryByText(/headline score counts only malicious/)).not.toBeInTheDocument();

    rerender(
      <ResultsView
        result={{ ...suspicious, verdict: 'malicious', detections: 3, suspiciousCount: 0 }}
        subject={subject}
        uploaded={false}
      />,
    );
    expect(screen.queryByText(/headline score counts only malicious/)).not.toBeInTheDocument();
  });

  it('aligns table headers and cells with the same padding', () => {
    const { container } = render(
      <ResultsView
        result={makeResult({ verdict: 'malicious', detections: 1, permalink: null })}
        subject={urlSubject}
        uploaded={false}
      />,
    );
    const headers = container.querySelectorAll('th[scope="col"]');
    const cells = container.querySelectorAll('td');
    expect(headers.length).toBeGreaterThanOrEqual(2);
    expect(cells.length).toBeGreaterThan(0);
    for (const header of headers) {
      expect(header.className).toContain('pl-3');
    }
    for (const cell of cells) {
      expect(cell.className).toContain('pl-3');
    }
    const summary = container.querySelector('summary');
    expect(summary?.className).toContain('after:ml-3');
  });

  it('renders hash-subject rows, the origin line and file wording', () => {
    const hashSubject = {
      kind: 'hash' as const,
      hash: 'a'.repeat(64),
      algorithm: 'sha256' as const,
    };
    const { container } = render(
      <ResultsView
        result={makeResult({
          verdict: 'malicious',
          detections: 1,
          details: {
            kind: 'file',
            name: 'file',
            size: 2048,
            mimeType: 'text/plain',
            sha256: hashSubject.hash,
            sha1: 'b'.repeat(40),
            md5: null,
          },
          permalink: null,
        })}
        subject={hashSubject}
        uploaded={false}
      />,
    );
    expect(screen.queryByText('File name')).not.toBeInTheDocument();
    expect(screen.getByText('Size')).toBeInTheDocument();
    expect(screen.getByText(hashSubject.hash)).toBeInTheDocument();
    expect(screen.getByText('b'.repeat(40))).toBeInTheDocument();
    expect(screen.getByText('Found by hash lookup. No file was involved.')).toBeInTheDocument();
    expect(screen.getByText(/flagged this file/)).toBeInTheDocument();
    expect(screen.getByText(/Be careful with this file/)).toBeInTheDocument();
    const links = container.querySelectorAll('dl a');
    expect(links).toHaveLength(0);
  });

  it('lists flagged engines first and keeps the disclosure closed', () => {
    const result = makeResult({
      detections: 2,
      suspiciousCount: 1,
      engines: [
        engine('Avast', 'harmless', 'clean'),
        engine('SuspiciousEngine', 'suspicious', 'Riskware'),
        engine('MaliciousEngine', 'malicious', 'Trojan'),
      ],
    });
    render(<ResultsView result={result} subject={urlSubject} uploaded={false} />);
    const table = screen.getByRole('table', { name: 'Engine results' });
    const names = within(table)
      .getAllByRole('row')
      .filter((row) => within(row).queryByRole('rowheader'))
      .map((row) => within(row).getByRole('rowheader').textContent);
    expect(names).toEqual(['MaliciousEngine', 'SuspiciousEngine']);

    const disclosure = screen.getByText('All engines (1)').closest('details');
    expect(disclosure).not.toBeNull();
    expect(disclosure).not.toHaveAttribute('open');
    expect(within(disclosure as HTMLElement).getByText('Avast')).toBeInTheDocument();
  });

  it('renders URLs and hashes as plain text with one report link', () => {
    const { container } = render(
      <ResultsView
        result={makeResult({
          details: {
            kind: 'file',
            name: 'server-name.txt',
            size: 2048,
            mimeType: 'text/plain',
            sha256: fileSubject.sha256,
            sha1: 'b'.repeat(40),
            md5: null,
          },
        })}
        subject={fileSubject}
        uploaded={false}
      />,
    );
    const list = container.querySelector('dl');
    expect(list).not.toBeNull();
    const links = within(list as HTMLElement).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent('View full report on VirusTotal');
    for (const value of [fileSubject.sha256, 'b'.repeat(40)]) {
      const element = screen.getByText(value);
      expect(element.tagName).toBe('SPAN');
      expect(element.closest('a')).toBeNull();
    }
  });
});

describe('ResultsSection', () => {
  it('moves focus to its heading', () => {
    render(<ResultsSection result={makeResult()} subject={urlSubject} uploaded={false} />);
    const heading = screen.getByRole('heading', { level: 2, name: 'Scan result' });
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(heading);
  });
});
