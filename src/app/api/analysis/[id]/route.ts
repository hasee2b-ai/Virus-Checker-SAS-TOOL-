import { isAnalysisId } from '@/lib/validation';
import { getConfiguredServerInfrastructure } from '@/server/container';
import { badRequest, limitRequest, noStoreJson, toErrorResponse } from '../../_shared/respond';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

interface RouteContext {
  readonly params: Promise<{ id: string }>;
}

export async function GET(request: Request, context: RouteContext): Promise<Response> {
  try {
    const infrastructure = getConfiguredServerInfrastructure();
    const limited = await limitRequest(infrastructure.ipLimiters.poll, request);
    if (limited) {
      return limited;
    }

    const id = (await context.params).id.trim();
    if (!isAnalysisId(id)) {
      return badRequest('Invalid analysis id.');
    }

    const outcome = await infrastructure.scanService.getAnalysis(id);
    if (outcome.kind === 'pending') {
      return noStoreJson({
        kind: 'pending',
        status: outcome.status,
        pollAfterSeconds: outcome.pollAfterSeconds,
      });
    }
    return noStoreJson({ kind: 'completed', result: outcome.result });
  } catch (error: unknown) {
    return toErrorResponse(error, 'GET /api/analysis/[id]');
  }
}
