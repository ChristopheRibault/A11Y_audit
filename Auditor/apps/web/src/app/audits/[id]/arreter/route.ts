import { handlePost, postCancel } from '../../_lib/form-posts.ts';

/** Arrêt demandé par l’auditeur. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return handlePost(request, () => postCancel(id));
}
