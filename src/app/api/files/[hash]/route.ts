import { isHashQuery } from '@/lib/scan-query';
import { getConfiguredServerInfrastructure } from '@/server/container';
import { badRequest, limitRequest, noStoreJson, toErrorResponse } from '../../_shared/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  readonly params: Promise<{ hash: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    let hash: string;
    try {
      hash = decodeURIComponent((await context.params).hash).trim();
    } catch {
      return badRequest('Invalid file hash.');
    }
    if (!isHashQuery(hash)) {
      return badRequest('Invalid file hash.');
    }

    const infrastructure = getConfiguredServerInfrastructure();
    const limited = await limitRequest(
      infrastructure.ipLimiters.lookup,
      request,
      infrastructure.trustProxy,
      infrastructure.clientIdentity,
    );
    if (limited) {
      return limited;
    }

    const outcome = await infrastructure.scanService.lookupByHash(hash.toLowerCase());
    if (outcome.kind === 'not_found') {
      return noStoreJson(
        { error: { code: 'not_found', message: 'No report found for this hash.' } },
        404,
      );
    }
    return noStoreJson({ kind: 'found', result: outcome.result });
  } catch (error: unknown) {
    return toErrorResponse(error, 'GET /api/files/[hash]');
  }
}
