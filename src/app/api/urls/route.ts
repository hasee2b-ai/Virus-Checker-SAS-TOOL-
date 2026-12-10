import { isRecord } from '@/lib/type-guards';
import { isPublicHttpUrl, normalizeScanUrl } from '@/lib/url';
import { getConfiguredServerInfrastructure } from '@/server/container';
import { badRequest, limitRequest, noStoreJson, toErrorResponse } from '../_shared/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  try {
    const infrastructure = getConfiguredServerInfrastructure();
    const limited = await limitRequest(
      infrastructure.ipLimiters.submit,
      request,
      infrastructure.trustProxy,
      infrastructure.clientIdentity,
    );
    if (limited) {
      return limited;
    }

    const contentType = request.headers.get('content-type') ?? '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return badRequest('Expected a JSON body.');
    }

    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return badRequest('Malformed JSON body.');
    }
    const record = isRecord(body) ? body : undefined;
    const rawUrl = record?.url;
    if (typeof rawUrl !== 'string') {
      return badRequest('A url string is required.');
    }
    const normalized = normalizeScanUrl(rawUrl);
    if (!normalized || !isPublicHttpUrl(normalized)) {
      return badRequest('The URL is not allowed.');
    }

    const outcome = await infrastructure.scanService.submitUrl(normalized);
    if (outcome.kind === 'queued') {
      return noStoreJson({
        kind: 'queued',
        analysisId: outcome.analysisId,
        pollAfterSeconds: outcome.pollAfterSeconds,
      });
    }
    return noStoreJson({ kind: 'result', result: outcome.result });
  } catch (error: unknown) {
    return toErrorResponse(error, 'POST /api/urls');
  }
}
