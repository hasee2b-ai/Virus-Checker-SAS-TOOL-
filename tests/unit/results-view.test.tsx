import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ResultsView } from '@/features/scan/results-view';
import { ResultsSection } from '@/features/scan/results-section';
import type { EngineResult, ScanResult, Verdict } from '@/types';

function engine(
  name: string,
  category: EngineResult['category'],
  result: string | null = null,
): EngineResult {
  return { engine: name, category, result };
}

function makeResult(overrides: Partial<ScanResult> = {}): ScanResult {
  return {
    analysisId: 'analysis-1',
    verdict: 'clean',
    detections: 0,
    suspiciousCount: 0,
    totalEngines: 3,
    engines: [engine('Avast', 'harmless'), engine('ClamAV', 'undetected')],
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
  const verdictCases: ReadonlyArray<readonly [Verdict, string, number, number, string, string]> = [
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
      '1 of 3 engines flagged this URL as suspicious.',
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
    'renders the %s verdict, consistent count and note',
    (verdict, label, malicious, suspicious, sentence, note) => {
      render(
        <ResultsView
          result={makeResult({ verdict, detections: malicious, suspiciousCount: suspicious })}
          submittedUrl="https://example.com/page"
        />,
      );
      expect(screen.getAllByText(label, { exact: true }).length).toBeGreaterThan(0);
      expect(screen.getByText(sentence)).toBeInTheDocument();
      expect(screen.getByText(note, { exact: false })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Read why' })).toHaveAttribute('href', '#faq');
    },
  );

  it('uses one label per engine category and only appends informative raw text', () => {
    const result = makeResult({
      engines: [
        engine('A', 'malicious', 'phishing'),
        engine('B', 'malicious', 'Malicious'),
        engine('C', 'suspicious', 'suspicious'),
        engine('D', 'harmless', 'clean'),
        engine('E', 'undetected', 'unrated'),
      ],
      detections: 2,
      suspiciousCount: 1,
    });
    render(<ResultsView result={result} submittedUrl="https://example.com/page" />);
    expect(screen.getByText('Malicious · phishing')).toBeInTheDocument();
    expect(screen.getByText('Malicious', { exact: true })).toBeInTheDocument();
    expect(screen.getByText('Suspicious', { exact: true })).toBeInTheDocument();
    expect(screen.getAllByText('Clean', { exact: true }).length).toBeGreaterThan(0);
    expect(screen.getByText('Not detected', { exact: true })).toBeInTheDocument();
    expect(screen.queryByText(/Suspicious: suspicious/)).not.toBeInTheDocument();
  });

  it('falls back to the typed URL and hides null rows', () => {
    const result = makeResult({
      details: { kind: 'url', url: null, finalUrl: null },
      permalink: null,
    });
    render(<ResultsView result={result} submittedUrl="https://typed.example/" />);
    expect(screen.getByText('https://typed.example/')).toBeInTheDocument();
    expect(screen.queryByText('Final URL')).not.toBeInTheDocument();
    expect(screen.queryByText('Full report')).not.toBeInTheDocument();
  });

  it('lists flagged engines first and keeps the all-engines disclosure closed', () => {
    const result = makeResult({
      detections: 2,
      suspiciousCount: 1,
      engines: [
        engine('Avast', 'harmless', 'clean'),
        engine('SuspiciousEngine', 'suspicious', 'Riskware'),
        engine('MaliciousEngine', 'malicious', 'Trojan'),
      ],
    });
    render(<ResultsView result={result} submittedUrl="https://example.com/page" />);
    const table = screen.getByRole('table', { name: 'Engine results' });
    const flaggedRows = within(table)
      .getAllByRole('row')
      .filter((row) => within(row).queryByRole('rowheader'));
    const names = flaggedRows.map((row) => within(row).getByRole('rowheader').textContent);
    expect(names).toEqual(['MaliciousEngine', 'SuspiciousEngine']);

    const disclosure = screen.getByText('All engines (1)').closest('details');
    expect(disclosure).not.toBeNull();
    expect(disclosure).not.toHaveAttribute('open');
    expect(within(disclosure as HTMLElement).getByText('Avast')).toBeInTheDocument();
  });

  it('has a captioned table with scoped headers', () => {
    render(<ResultsView result={makeResult()} submittedUrl="https://example.com/page" />);
    const table = screen.getByRole('table', { name: 'Engine results' });
    expect(within(table).getByRole('columnheader', { name: 'Engine' })).toHaveAttribute(
      'scope',
      'col',
    );
    expect(within(table).getByRole('columnheader', { name: 'Result' })).toHaveAttribute(
      'scope',
      'col',
    );
  });

  it('renders URL and Final URL as plain text, never links', () => {
    const { container } = render(
      <ResultsView result={makeResult()} submittedUrl="https://example.com/page" />,
    );
    const definitionList = container.querySelector('dl');
    expect(definitionList).not.toBeNull();
    const links = within(definitionList as HTMLElement).getAllByRole('link');
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveTextContent('View full report on VirusTotal');

    for (const value of ['https://example.com/page', 'https://example.com/final']) {
      const element = screen.getByText(value);
      expect(element.tagName).toBe('SPAN');
      expect(element.closest('a')).toBeNull();
    }
  });

  it('wraps long hashes and renders file details', () => {
    const hash = 'a'.repeat(64);
    render(
      <ResultsView
        result={makeResult({
          details: {
            kind: 'file',
            name: 'sample.exe',
            size: 2048,
            mimeType: 'PE32',
            sha256: hash,
            sha1: 'b'.repeat(40),
            md5: null,
          },
        })}
        submittedUrl=""
      />,
    );
    expect(screen.getByText(hash)).toHaveClass('break-all', 'font-mono');
    expect(screen.getByText('sample.exe')).toBeInTheDocument();
    expect(screen.getByText('2 KB')).toBeInTheDocument();
  });
});

describe('ResultsSection', () => {
  it('moves focus to its heading when mounted', () => {
    render(<ResultsSection result={makeResult()} submittedUrl="https://example.com/page" />);
    const heading = screen.getByRole('heading', { level: 2, name: 'Scan result' });
    expect(heading).toHaveAttribute('tabindex', '-1');
    expect(document.activeElement).toBe(heading);
  });
});
