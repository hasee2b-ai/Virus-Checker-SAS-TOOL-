'use client';

import { faqLinkLabel, verdictNote } from '@/content/results';
import { describeDetections } from '@/lib/detections';
import { formatBytes } from '@/lib/format';
import type { EngineResult, ScanResult } from '@/types';
import { describeEngineResult, presentVerdict } from './verdict-presentation';

function isFlagged(engine: EngineResult): boolean {
  return engine.category === 'malicious' || engine.category === 'suspicious';
}

function engineRank(engine: EngineResult): number {
  return engine.category === 'malicious' ? 0 : 1;
}

export interface ResultsViewProps {
  readonly result: ScanResult;
  readonly submittedUrl: string;
}

export function ResultsView({ result, submittedUrl }: ResultsViewProps): React.JSX.Element {
  const verdict = presentVerdict(result.verdict);
  const flagged = result.engines.filter(isFlagged).sort((a, b) => {
    const rank = engineRank(a) - engineRank(b);
    return rank !== 0 ? rank : a.engine.localeCompare(b.engine);
  });
  const others = result.engines.filter((engine) => !isFlagged(engine));
  const details = result.details;
  const subject = details.kind === 'url' ? 'URL' : 'file';
  const shownUrl = details.kind === 'url' ? (details.url ?? submittedUrl) : null;

  return (
    <>
      <p
        className={`text-display font-semibold leading-[1.05] tracking-[-0.03em] ${verdict.colorClass}`}
      >
        {verdict.label}
      </p>
      <p className="mt-4 max-w-[65ch] text-body">
        {describeDetections(
          {
            malicious: result.detections,
            suspicious: result.suspiciousCount,
            total: result.totalEngines,
          },
          subject,
        )}
      </p>
      <p className="mt-3 text-small text-muted">
        {verdictNote({ verdict: result.verdict, subject })}{' '}
        <a
          href="#faq"
          className="text-accent underline decoration-1 underline-offset-4 hover:text-text"
        >
          {faqLinkLabel}
        </a>
      </p>

      <dl className="mt-8 border-t border-divider">
        {shownUrl !== null ? (
          <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
            <dt className="text-small text-muted">URL</dt>
            <dd>
              <span className="break-all font-mono text-mono">{shownUrl}</span>
            </dd>
          </div>
        ) : null}
        {details.kind === 'url' && details.finalUrl !== null ? (
          <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
            <dt className="text-small text-muted">Final URL</dt>
            <dd>
              <span className="break-all font-mono text-mono">{details.finalUrl}</span>
            </dd>
          </div>
        ) : null}
        {details.kind === 'file' ? (
          <>
            <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
              <dt className="text-small text-muted">File name</dt>
              <dd className="break-all">{details.name}</dd>
            </div>
            <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
              <dt className="text-small text-muted">Size</dt>
              <dd>{formatBytes(details.size)}</dd>
            </div>
            <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
              <dt className="text-small text-muted">Type</dt>
              <dd>{details.mimeType}</dd>
            </div>
            <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
              <dt className="text-small text-muted">SHA-256</dt>
              <dd className="break-all font-mono text-mono">{details.sha256}</dd>
            </div>
            {details.sha1 !== null ? (
              <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
                <dt className="text-small text-muted">SHA-1</dt>
                <dd className="break-all font-mono text-mono">{details.sha1}</dd>
              </div>
            ) : null}
            {details.md5 !== null ? (
              <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
                <dt className="text-small text-muted">MD5</dt>
                <dd className="break-all font-mono text-mono">{details.md5}</dd>
              </div>
            ) : null}
          </>
        ) : null}
        {result.permalink !== null ? (
          <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
            <dt className="text-small text-muted">Full report</dt>
            <dd>
              <a
                href={result.permalink}
                rel="noopener noreferrer"
                className="text-accent underline decoration-1 underline-offset-4 hover:text-text"
              >
                View full report on VirusTotal
              </a>
            </dd>
          </div>
        ) : null}
      </dl>

      <table className="mt-8 w-full table-fixed border-collapse text-left">
        <caption className="mb-3 text-left text-small text-muted">Engine results</caption>
        <thead>
          <tr className="border-b border-divider">
            <th scope="col" className="w-2/5 py-2 text-small font-semibold">
              Engine
            </th>
            <th scope="col" className="py-2 text-small font-semibold">
              Result
            </th>
          </tr>
        </thead>
        <tbody>
          {flagged.map((engine) => (
            <tr key={engine.engine} className="border-b border-divider align-top">
              <th scope="row" className="py-2 pr-3 text-body font-semibold">
                {engine.engine}
              </th>
              <td className="break-words py-2 pl-3 text-body text-muted">
                {describeEngineResult(engine)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {others.length > 0 ? (
        <details className="group mt-4 border-b border-divider">
          <summary className="flex min-h-11 cursor-pointer items-center text-body font-semibold after:text-body after:text-accent after:content-['+'] group-open:after:content-['−']">
            All engines ({others.length})
          </summary>
          <table className="mb-4 w-full table-fixed border-collapse text-left">
            <caption className="sr-only">All remaining engine results</caption>
            <thead>
              <tr className="border-b border-divider">
                <th scope="col" className="w-2/5 py-2 text-small font-semibold">
                  Engine
                </th>
                <th scope="col" className="py-2 text-small font-semibold">
                  Result
                </th>
              </tr>
            </thead>
            <tbody>
              {others.map((engine) => (
                <tr key={engine.engine} className="border-b border-divider align-top">
                  <th scope="row" className="py-2 pr-3 text-body font-semibold">
                    {engine.engine}
                  </th>
                  <td className="break-words py-2 pl-3 text-body text-muted">
                    {describeEngineResult(engine)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      ) : null}
    </>
  );
}
