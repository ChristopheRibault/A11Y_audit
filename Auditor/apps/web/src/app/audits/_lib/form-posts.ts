import { getDataState, type ServiceContext } from '../../../server/context.ts';
import { putFlash } from '../../../server/flash.ts';
import {
  AuditActionError,
  AuditNotFoundError,
  cancelAudit,
  createAudit,
  deleteAudit,
  launchAudit,
  parseAuditForm,
  readAuditForm,
  updateAudit,
  type AuditFormFields,
  type FieldError,
} from '../../../server/services/index.ts';

// Envois des formulaires (spec 5.2, §7) : formulaires HTML ordinaires (`method="post"` et adresse
// explicite) reçus par des Route Handlers. Les Server Actions de React écrivent `action=""`, refusé
// par le validateur HTML (critère 8.2). Chaque envoi lit le formulaire, appelle un service, redirige.

/** Saisies, erreurs et lignes à afficher, gardées entre deux envois (`server/flash.ts`). */
export interface AuditFormState {
  fields: AuditFormFields;
  errors: FieldError[];
  addPage: boolean;
}

/** Refus d'une action, affiché sur la vue d'ensemble. */
export interface ActionNotice {
  message: string;
  runningAuditId: string | null;
}

/** Valeur du bouton « Ajouter une page » (`name="intent"`). */
export const ADD_PAGE_INTENT = 'ajouter-page';

/** Adresses des envois. */
export const postPaths = {
  create: '/audits/nouveau/envoi',
  update: (id: string) => `/audits/${id}/modifier/envoi`,
  delete: (id: string) => `/audits/${id}/supprimer/envoi`,
  launch: (id: string) => `/audits/${id}/lancer`,
  cancel: (id: string) => `/audits/${id}/arreter`,
};

/** Adresse où aller après l'envoi. */
type Outcome = string;

const formPath = (auditId: string | null) =>
  auditId === null ? '/audits/nouveau' : `/audits/${auditId}/modifier`;

/** Formulaire réaffiché avec ses saisies (erreurs, ou une ligne de plus). */
const redisplay = (auditId: string | null, state: AuditFormState): Outcome =>
  `${formPath(auditId)}?saisie=${putFlash(state)}`;

/** Action sur un audit : inconnu → sa vue (404) ; refus → message sur sa vue d'ensemble. */
function onAudit(auditId: string, work: (ctx: ServiceContext) => Outcome): Outcome {
  const state = getDataState();
  if (state.kind !== 'ready') return '/';
  try {
    return work(state.context);
  } catch (error) {
    if (error instanceof AuditNotFoundError) return `/audits/${auditId}`;
    if (error instanceof AuditActionError) {
      const notice: ActionNotice = {
        message: error.message,
        runningAuditId: error.runningAuditId,
      };
      return `/audits/${auditId}?message=${putFlash(notice)}`;
    }
    throw error;
  }
}

const addPageRequested = (formData: FormData) => formData.get('intent') === ADD_PAGE_INTENT;

export function postCreate(formData: FormData): Outcome {
  const fields = readAuditForm(formData);
  if (addPageRequested(formData)) return redisplay(null, { fields, errors: [], addPage: true });
  // Formulaire invalide : rien n'est créé, pas même la base.
  const parsed = parseAuditForm(fields);
  if (!parsed.ok) return redisplay(null, { fields, errors: parsed.errors, addPage: false });
  const state = getDataState({ create: true });
  if (state.kind !== 'ready') return '/audits/nouveau';
  const result = createAudit(state.context, fields);
  return result.ok
    ? `/audits/${result.id}`
    : redisplay(null, { fields, errors: result.errors, addPage: false });
}

export function postUpdate(auditId: string, formData: FormData): Outcome {
  const fields = readAuditForm(formData);
  if (addPageRequested(formData)) return redisplay(auditId, { fields, errors: [], addPage: true });
  return onAudit(auditId, (ctx) => {
    const result = updateAudit(ctx, auditId, fields);
    return result.ok
      ? `/audits/${auditId}`
      : redisplay(auditId, { fields, errors: result.errors, addPage: false });
  });
}

export const postDelete = (auditId: string): Outcome =>
  onAudit(auditId, (ctx) => {
    deleteAudit(ctx, auditId);
    return '/';
  });

export const postLaunch = (auditId: string): Outcome =>
  onAudit(auditId, (ctx) => {
    launchAudit(ctx, auditId);
    return `/audits/${auditId}`;
  });

export const postCancel = (auditId: string): Outcome =>
  onAudit(auditId, (ctx) => {
    cancelAudit(ctx, auditId);
    return `/audits/${auditId}`;
  });

/**
 * Envoi venu d'une page de l'application ? Next ne vérifie l'origine que pour les Server Actions :
 * ici, l'en-tête `Origin` doit être celui de l'application (protection contre les envois d'autres sites).
 */
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  const host = request.headers.get('host');
  return origin !== null && host !== null && new URL(origin).host === host;
}

/** Route Handler d'un envoi : origine vérifiée, puis redirection 303 vers l'écran suivant. */
export async function handlePost(
  request: Request,
  work: (formData: FormData) => Outcome,
): Promise<Response> {
  if (!sameOrigin(request))
    return new Response('Envoi refusé : origine inconnue.', { status: 403 });
  const location = work(await request.formData());
  return new Response(null, { status: 303, headers: { location } });
}
