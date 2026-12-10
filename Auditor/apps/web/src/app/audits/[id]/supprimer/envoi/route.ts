import { handlePost, postDelete } from '../../../_lib/form-posts.ts';

/** Suppression confirmée d’un brouillon. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return handlePost(request, () => postDelete(id));
}
