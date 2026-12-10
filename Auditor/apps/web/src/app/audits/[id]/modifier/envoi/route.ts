import { handlePost, postUpdate } from '../../../_lib/form-posts.ts';

/** Envoi du formulaire « Modifier ». */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await params;
  return handlePost(request, (formData) => postUpdate(id, formData));
}
