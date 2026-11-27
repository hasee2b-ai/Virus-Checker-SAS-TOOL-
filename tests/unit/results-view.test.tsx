import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ResultsView } from '@/features/scan/results-view';
import { ResultsSection } from '@/features/scan/results-section';
import type { EngineResult, ScanResult, Verdict } from '@/types';

function engine(name: string, category: EngineResult['category']): EngineResult {
  return { engine: name, category, result: category === 'malicious' ? 'Trojan' : null };
}

function makeResult(overrides: Partial<ScanResult> = {}): ScanResult {
  return {
    analysisId: 'analysis-1',
    verdict: 'clean',
    detections: 0,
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
  it.each([
    ['clean', 'Clean'],
    ['suspicious', 'Suspicious'],
    ['malicious', 'Malicious'],
  ] as ReadonlyArray<readonly [Verdict, string]>)(
    'renders the %s verdict and tally',
    (verdict, label) => {
      render(
        <ResultsView result={makeResult({ verdict })} submittedUrl="https://example.com/page" />,
      );
      expect(screen.getByText(label)).toBeInTheDocument();
      expect(screen.getByText(/engines flagged this URL/)).toHaveTextContent('0 of 3');
    },
  );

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

  it('lists flagged engines first and keeps the rest in a disclosure', () => {
    const result = makeResult({
      detections: 2,
      engines: [
        engine('Avast', 'harmless'),
        engine('SuspiciousEngine', 'suspicious'),
        engine('MaliciousEngine', 'malicious'),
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
