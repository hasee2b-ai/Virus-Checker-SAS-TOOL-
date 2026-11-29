/** Recorded-shape fixtures based on the official VirusTotal v3 docs. Never from the live API. */

const SHA256 = 'a'.repeat(64);

export const fileReportFound: unknown = {
  data: {
    id: SHA256,
    type: 'file',
    attributes: {
      meaningful_name: 'sample.exe',
      size: 2048,
      type_description: 'PE32 executable',
      sha1: 'b'.repeat(40),
      md5: 'c'.repeat(32),
      last_analysis_stats: {
        harmless: 60,
        malicious: 2,
        suspicious: 1,
        undetected: 7,
        timeout: 1,
        'confirmed-timeout': 0,
        failure: 1,
        'type-unsupported': 1,
      },
      last_analysis_results: {
        ALYac: { category: 'malicious', engine_name: 'ALYac', result: 'Trojan.Generic' },
        Avast: { category: 'harmless', engine_name: 'Avast', result: 'clean' },
        ClamAV: { category: 'undetected', engine_name: 'ClamAV', result: null },
        Broken: { category: 'unknown', engine_name: 'Broken', result: 'ignored' },
      },
    },
  },
};

export const fileReportNotFound: unknown = {
  error: { code: 'NotFoundError', message: 'File not found' },
};

export const urlSubmitResponse: unknown = {
  data: { id: 'analysis-123', type: 'analysis' },
};

export const analysisQueued: unknown = {
  data: {
    id: 'analysis-123',
    type: 'analysis',
    attributes: { status: 'queued', stats: {}, results: {} },
  },
};

export const analysisInProgress: unknown = {
  data: {
    id: 'analysis-123',
    type: 'analysis',
    attributes: {
      status: 'in-progress',
      stats: { harmless: 2, malicious: 1, suspicious: 0, undetected: 1, timeout: 0 },
      results: {
        ALYac: { category: 'malicious', engine_name: 'ALYac', result: 'Trojan.Generic' },
      },
    },
  },
};

export const analysisCompleted: unknown = {
  data: {
    id: 'analysis-123',
    type: 'analysis',
    attributes: {
      status: 'completed',
      date: 1_700_000_000,
      url: 'https://example.com/page',
      final_url: 'https://example.com/final',
      stats: { harmless: 60, malicious: 4, suspicious: 0, undetected: 6, timeout: 0 },
      results: {
        ALYac: { category: 'malicious', engine_name: 'ALYac', result: 'Trojan.Generic' },
        Avast: { category: 'harmless', engine_name: 'Avast', result: 'clean' },
      },
    },
  },
};

/** Completed analysis with no URL context in the object (cold-instance case). */
export const analysisCompletedNoContext: unknown = {
  data: {
    id: 'analysis-123',
    type: 'analysis',
    attributes: {
      status: 'completed',
      date: 1_700_000_000,
      stats: { harmless: 60, malicious: 4, suspicious: 0, undetected: 6, timeout: 0 },
      results: {
        ALYac: { category: 'malicious', engine_name: 'ALYac', result: 'Trojan.Generic' },
        Avast: { category: 'harmless', engine_name: 'Avast', result: 'clean' },
      },
    },
  },
};

/** Documented POST /files response: analysis descriptor with a base64-like id. */
export const fileSubmitResponse: unknown = {
  data: { type: 'analysis', id: 'file-analysis-123' },
};

export const rateLimitedResponse: unknown = {
  error: { code: 'TooManyRequestsError', message: 'Too many requests' },
};

export const quotaExceededResponse: unknown = {
  error: { code: 'QuotaExceededError', message: 'Daily quota exceeded' },
};

export const invalidInputResponse: unknown = {
  error: { code: 'InvalidArgumentError', message: 'Invalid argument' },
};

export const upstreamErrorResponse: unknown = {
  error: { code: 'TransientError', message: 'Try again later' },
};

export const malformedJsonBody = '{ "data": ';
