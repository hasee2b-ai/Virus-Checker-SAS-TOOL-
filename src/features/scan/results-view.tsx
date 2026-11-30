'use client';

import { faqLinkLabel, suspiciousHeadlineNote, verdictNote } from '@/content/results';
import { scanCopy } from '@/content/scan';
import { describeDetections } from '@/lib/detections';
import { formatBytes } from '@/lib/format';
import type { ScanResult } from '@/types';
import type { ScanSubject } from './scan-machine';
import { describeEngineResult, presentVerdict } from './verdict-presentation';

/** Shared table-cell padding so headers line up with their cells. */
const CELL_PADDING = 'py-2 pl-3';

function isFlagged(engine: ScanResult['engines'][number]): boolean {
  return engine.category === 'malicious' || engine.category === 'suspicious';
}

function engineRank(engine: ScanResult['engines'][number]): number {
  return engine.category === 'malicious' ? 0 : 1;
}

function row(label: string, value: string, mono = false): React.JSX.Element {
  return (
    <div className="grid gap-1 border-b border-divider py-4 md:grid-cols-[12rem_minmax(0,1fr)] md:gap-8">
      <dt className="text-small text-muted">{label}</dt>
      <dd>
        <span className={mono ? 'break-all font-mono text-mono' : 'break-all'}>{value}</span>
      </dd>
    </div>
  );
}

export interface ResultsViewProps {
  readonly result: ScanResult;
  readonly subject: ScanSubject;
  readonly uploaded: boolean;
}

export function ResultsView({ result, subject, uploaded }: ResultsViewProps): React.JSX.Element {
  const verdict = presentVerdict(result.verdict);
  const word = subject.kind === 'url' ? 'URL' : 'file';
  const flagged = result.engines.filter(isFlagged).sort((a, b) => {
    const rank = engineRank(a) - engineRank(b);
    return rank !== 0 ? rank : a.engine.localeCompare(b.engine);
  });
  const others = result.engines.filter((engine) => !isFlagged(engine));
  const details = result.details;
  const shownUrl = subject.kind === 'url' ? subject.url : null;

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
          word,
        )}
      </p>
      <p className="mt-3 text-small text-muted">
        {verdictNote({ verdict: result.verdict, subject: word })}{' '}
        <a
          href="#faq"
          className="text-accent underline decoration-1 underline-offset-4 hover:text-text"
        >
          {faqLinkLabel}
        </a>
      </p>
      {result.detections === 0 && result.suspiciousCount > 0 ? (
        <p className="mt-2 text-small text-muted">{suspiciousHeadlineNote(word)}</p>
      ) : null}

      <dl className="mt-8 border-t border-divider">
        {shownUrl !== null ? row('URL', shownUrl, true) : null}
        {details.kind === 'url' && details.finalUrl !== null
          ? row('Final URL', details.finalUrl, true)
          : null}
        {details.kind === 'file' && details.name && details.name !== 'file'
          ? row('File name', details.name)
          : null}
        {details.kind === 'file' ? (
          <>
            {row('Size', formatBytes(details.size))}
            {row('SHA-256', details.sha256, true)}
            {details.sha1 !== null ? row('SHA-1', details.sha1, true) : null}
            {details.md5 !== null ? row('MD5', details.md5, true) : null}
            {details.mimeType !== 'unknown' ? row('Type', details.mimeType) : null}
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

      <p className="mt-3 text-small text-muted">
        {subject.kind === 'hash'
          ? scanCopy.foundByHashLookup
          : subject.kind === 'file'
            ? uploaded
              ? scanCopy.uploadedForScan
              : scanCopy.foundByHash
            : ''}
      </p>

      <table className="mt-8 w-full table-fixed border-collapse text-left">
        <caption className="mb-3 text-left text-small text-muted">Engine results</caption>
        <thead>
          <tr className="border-b border-divider">
            <th scope="col" className={`w-2/5 ${CELL_PADDING} text-small font-semibold`}>
              Engine
            </th>
            <th scope="col" className={`${CELL_PADDING} text-small font-semibold`}>
              Result
            </th>
          </tr>
        </thead>
        <tbody>
          {flagged.map((engine) => (
            <tr key={engine.engine} className="border-b border-divider align-top">
              <th scope="row" className={`${CELL_PADDING} pr-3 text-body font-semibold`}>
                {engine.engine}
              </th>
              <td className={`break-words ${CELL_PADDING} text-body text-muted`}>
                {describeEngineResult(engine)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {others.length > 0 ? (
        <details className="group mt-4 border-b border-divider">
          <summary className="flex min-h-11 cursor-pointer items-center text-body font-semibold after:ml-3 after:text-body after:text-accent after:content-['+'] group-open:after:content-['âˆ’']">
            All engines ({others.length})
          </summary>
          <table className="mb-4 w-full table-fixed border-collapse text-left">
            <caption className="sr-only">All remaining engine results</caption>
            <thead>
              <tr className="border-b border-divider">
                <th scope="col" className={`w-2/5 ${CELL_PADDING} text-small font-semibold`}>
                  Engine
                </th>
                <th scope="col" className={`${CELL_PADDING} text-small font-semibold`}>
                  Result
                </th>
              </tr>
            </thead>
            <tbody>
              {others.map((engine) => (
                <tr key={engine.engine} className="border-b border-divider align-top">
                  <th scope="row" className={`${CELL_PADDING} pr-3 text-body font-semibold`}>
                    {engine.engine}
                  </th>
                  <td className={`break-words ${CELL_PADDING} text-body text-muted`}>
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
