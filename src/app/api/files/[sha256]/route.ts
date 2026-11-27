import { isSha256 } from '@/lib/validation';
import { getConfiguredServerInfrastructure } from '@/server/container';
import { badRequest, limitRequest, noStoreJson, toErrorResponse } from '../../_shared/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  readonly params: Promise<{ sha256: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const infrastructure = getConfiguredServerInfrastructure();
    const limited = await limitRequest(infrastructure.ipLimiters.lookup, request);
    if (limited) {
      return limited;
    }

    const sha256 = (await context.params).sha256.trim().toLowerCase();
    if (!isSha256(sha256)) {
      return badRequest('Invalid file hash.');
    }

    const outcome = await infrastructure.scanService.lookupFile(sha256);
    if (outcome.kind === 'not_found') {
      return noStoreJson(
        { error: { code: 'not_found', message: 'No report found for this file.' } },
        404,
      );
    }
    return noStoreJson({ kind: 'found', result: outcome.result });
  } catch (error: unknown) {
    return toErrorResponse(error, 'GET /api/files/[sha256]');
  }
}
