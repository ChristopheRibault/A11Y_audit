import { getDataState } from '../../../../server/context.ts';
import { AuditNotFoundError, getAuditProgress } from '../../../../server/services/index.ts';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'cache-control': 'no-store' };

/** Avancement d'un audit en JSON (spec 5.2, §6.3) : lecture seule, jamais mis en cache. */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  const state = getDataState();
  if (state.kind !== 'ready') {
    return Response.json(
      { error: 'Base d’audits indisponible.' },
      { status: 503, headers: NO_STORE },
    );
  }
  try {
    return Response.json(getAuditProgress(state.context, id), { headers: NO_STORE });
  } catch (error) {
    if (error instanceof AuditNotFoundError) {
      return Response.json({ error: 'Audit introuvable.' }, { status: 404, headers: NO_STORE });
    }
    throw error;
  }
}
