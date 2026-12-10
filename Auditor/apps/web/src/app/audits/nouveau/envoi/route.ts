import { handlePost, postCreate } from '../../_lib/form-posts.ts';

/** Envoi du formulaire « Nouvel audit ». */
export function POST(request: Request): Promise<Response> {
  return handlePost(request, postCreate);
}
