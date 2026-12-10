import { getFlash } from '../../../server/flash.ts';
import { emptyAuditForm, formRows, type AuditFormFields } from '../../../server/services/index.ts';
import type { AuditFormState } from '../_lib/form-posts.ts';

export interface FormSearchParams {
  saisie?: string | string[];
}

/** État du formulaire : saisies gardées par la dernière action (jeton `saisie`), sinon `initial`. */
export function formStateFrom(
  searchParams: FormSearchParams,
  initial: () => AuditFormFields = emptyAuditForm,
) {
  const kept = getFlash<AuditFormState>(searchParams.saisie);
  const fields = kept?.fields ?? initial();
  const errors = kept?.errors ?? [];
  return { fields, errors, rows: formRows(fields, { addPage: kept?.addPage === true }) };
}

/** Titre du document : préfixé « Erreur : » quand le formulaire est réaffiché avec des erreurs. */
export function formTitle(title: string, searchParams: FormSearchParams): string {
  const kept = getFlash<AuditFormState>(searchParams.saisie);
  return kept !== undefined && kept.errors.length > 0 ? `Erreur : ${title}` : title;
}
