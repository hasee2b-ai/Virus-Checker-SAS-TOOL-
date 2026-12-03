import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { VtUploadLink } from '@/components/vt-upload-link';
import { faqItems } from '@/content/faq';
import { howItWorksSteps } from '@/content/how-it-works';
import { scanCopy } from '@/content/scan';
import { site } from '@/content/site';
import { HASH_MAX_BYTES, UPLOAD_MAX_BYTES, VERDICT, VIRUSTOTAL_UPLOAD_URL } from '@/lib/constants';
import { formatBytes } from '@/lib/format';

describe('scan content and constants', () => {
  it('uses the documented VirusTotal upload URL and host', () => {
    const url = new URL(VIRUSTOTAL_UPLOAD_URL);
    expect(url.protocol).toBe('https:');
    expect(['virustotal.com', 'www.virustotal.com']).toContain(url.hostname);
  });

  it('renders the upload link with safe attributes and hidden new-tab text', () => {
    render(<VtUploadLink />);
    const link = screen.getByRole('link', { name: /Scan a large file on VirusTotal/ });
    expect(link).toHaveAttribute('href', VIRUSTOTAL_UPLOAD_URL);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    expect(link.querySelector('.sr-only')).toHaveTextContent('(opens in a new tab)');
  });

  it('explains hash lookup in the copy and keeps the privacy line state-independent', () => {
    expect(site.scanNote).toBe(
      'Looking up a hash or checking a file sends only its fingerprint to VirusTotal. Uploaded files and submitted URLs are shared with VirusTotal and its security partners.',
    );
    const hashFaq = faqItems.find((item) => item.id === 'hash');
    expect(hashFaq?.question).toBe('Can I look up a file hash?');
    expect(hashFaq?.answer).toContain('MD5, SHA-1 or SHA-256');
    expect(hashFaq?.answer).toContain(
      'Domains, IP addresses and free-text search are not supported.',
    );
    expect(howItWorksSteps[0]?.body).toContain('Paste an MD5, SHA-1 or SHA-256 hash');
  });

  it('states that uploads pass through this site and are not stored', () => {
    expect(scanCopy.confirmBody).toContain('this site sends the file to VirusTotal');
    expect(scanCopy.confirmBody).toContain('We don’t store it.');
    expect(scanCopy.uploading('sample.txt')).toBe('Sending sample.txt to VirusTotal...');
    const dataFaq = faqItems.find((item) => item.id === 'data');
    expect(dataFaq?.answer).toContain('passes through this site’s server');
    expect(dataFaq?.answer).toContain('only the file’s SHA-256 fingerprint');
    expect(dataFaq?.answer).toContain('when Redis is configured, in a database hosted by Upstash');
    const confirmStep = howItWorksSteps.find((step) => step.id === 'confirm');
    expect(confirmStep?.body).toContain('passes through this site’s server');
    expect(confirmStep?.body).toContain('not stored here');
  });

  it('explains the headline score in the verdict FAQ', () => {
    const verdictFaq = faqItems.find((item) => item.id === 'verdict');
    expect(verdictFaq?.answer).toContain('shown as “Suspicious”');
    expect(verdictFaq?.answer).toContain('headline score counts only malicious detections');
    expect(verdictFaq?.answer).toContain(String(VERDICT.maliciousThreshold));
  });

  it('never claims files can be checked at any size', () => {
    const directory = path.join(process.cwd(), 'src/content');
    const files = fs.readdirSync(directory).filter((name) => name.endsWith('.ts'));
    const banned = /\b(any size|whatever its size|no matter (the|its) size|no size limit)\b/i;
    const offenders = files.filter((name) =>
      banned.test(fs.readFileSync(path.join(directory, name), 'utf8')),
    );
    expect(offenders).toEqual([]);
  });

  it('derives every stated limit from the shared constants', () => {
    expect(scanCopy.largeFileNote).toContain(formatBytes(UPLOAD_MAX_BYTES));
    expect(scanCopy.tooLarge('sample.txt')).toContain(formatBytes(UPLOAD_MAX_BYTES));
    expect(scanCopy.errors.too_large).toContain(formatBytes(HASH_MAX_BYTES));
    const limitsFaq = faqItems.find((item) => item.id === 'limits');
    expect(limitsFaq?.answer).toContain(formatBytes(HASH_MAX_BYTES));
    expect(limitsFaq?.answer).toContain(formatBytes(UPLOAD_MAX_BYTES));
    const hashStep = howItWorksSteps.find((step) => step.id === 'hash');
    expect(hashStep?.body).toContain(formatBytes(HASH_MAX_BYTES));
  });

  it('changes the rendered copy when a constant is mocked', async () => {
    vi.resetModules();
    vi.doMock('@/lib/constants', async () => {
      const actual = await vi.importActual<Record<string, unknown>>('@/lib/constants');
      return { ...actual, UPLOAD_MAX_BYTES: 999 };
    });
    try {
      const fresh = await import('@/content/scan');
      expect(fresh.scanCopy.largeFileNote).toContain('999 B');
    } finally {
      vi.doUnmock('@/lib/constants');
      vi.resetModules();
    }
  });
});
