import { handlePost, postLaunch } from '../../_lib/form-posts.ts';

/** Lancement ou relance du moteur. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return handlePost(request, () => postLaunch(id));
}
