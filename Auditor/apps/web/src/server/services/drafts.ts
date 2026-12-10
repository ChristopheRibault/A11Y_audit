import {
  AuditStateError,
  RunInProgressError,
  UnknownAuditError,
  type AuditStatus,
  type StoredAuditSummary,
} from '@a11y-auditor/core/store';
import type { ServiceContext } from '../context.ts';
import {
  auditFormFrom,
  parseAuditForm,
  type AuditFormFields,
  type FieldError,
} from './audit-form.ts';
import { AUDIT_STATUS_LABELS, AuditNotFoundError } from './audits.ts';
import { auditTitle } from './format.ts';

/** Action refusée dans l'état actuel de l'audit : `message` est affiché tel quel. */
export class AuditActionError extends Error {
  /** Audit en cours qui bloque un lancement, s'il y en a un. */
  readonly runningAuditId: string | null;

  constructor(message: string, runningAuditId: string | null = null) {
    super(message);
    this.name = 'AuditActionError';
    this.runningAuditId = runningAuditId;
  }
}

export type SaveResult = { ok: true; id: string } | { ok: false; errors: FieldError[] };

/** Message enregistré quand l'auditeur arrête un audit. */
export const CANCEL_MESSAGE = 'Arrêté à la demande de l’auditeur.';

export interface AuditProgress {
  status: AuditStatus;
  statusLabel: string;
  position: number;
  total: number;
  url: string | null;
  /** « Démarrage… », « Page 2 sur 4 : https://… », « Audit terminé : résultats disponibles. », message d'échec. */
  label: string;
  /** Le lancement est fini (réussi, échoué ou arrêté) : la vue est à recharger. */
  finished: boolean;
}

const ALREADY_LAUNCHED = 'Cet audit a déjà été lancé.';

/**
 * Exécute une opération du dépôt en traduisant ses erreurs : audit inconnu → `AuditNotFoundError`,
 * état qui ne permet pas l'opération → `AuditActionError(stateMessage)`.
 */
function guarded<T>(auditId: string, stateMessage: string, work: () => T): T {
  try {
    return work();
  } catch (error) {
    if (error instanceof UnknownAuditError) throw new AuditNotFoundError(auditId);
    if (error instanceof AuditStateError) throw new AuditActionError(stateMessage);
    throw error;
  }
}

/** Résumé d'un audit, après clôture des lancements sans nouvelles ; inconnu : `AuditNotFoundError`. */
function currentSummary(ctx: ServiceContext, auditId: string): StoredAuditSummary {
  ctx.repository.expireStaleRuns();
  const summary = ctx.repository.listAudits().find((audit) => audit.id === auditId);
  if (summary === undefined) throw new AuditNotFoundError(auditId);
  return summary;
}

/** Écran « Modifier » : titre, audit modifiable (brouillon ou interrompu), champs préremplis. */
export function getEditForm(
  ctx: ServiceContext,
  auditId: string,
): { title: string; editable: boolean; fields: AuditFormFields } {
  ctx.repository.expireStaleRuns();
  const audit = ctx.repository.getAudit(auditId);
  if (audit === null) throw new AuditNotFoundError(auditId);
  return {
    title: auditTitle(audit.name, audit.createdAt, ctx.timeZone),
    editable: audit.status === 'draft' || audit.status === 'interrupted',
    fields: auditFormFrom(audit),
  };
}

/** Crée un brouillon (spec 5.2, §6.1). */
export function createAudit(ctx: ServiceContext, fields: AuditFormFields): SaveResult {
  const parsed = parseAuditForm(fields);
  if (!parsed.ok) return parsed;
  const id = ctx.newId();
  ctx.repository.createDraft({
    id,
    ...parsed.draft,
    info: { engine: ctx.engine, referential: ctx.referential },
  });
  return { ok: true, id };
}

/** Modifie un brouillon ou un audit interrompu. */
export function updateAudit(
  ctx: ServiceContext,
  auditId: string,
  fields: AuditFormFields,
): SaveResult {
  const parsed = parseAuditForm(fields);
  if (!parsed.ok) return parsed;
  guarded(auditId, 'Cet audit ne peut plus être modifié : il a été lancé.', () =>
    ctx.repository.updateDraft(auditId, parsed.draft),
  );
  return { ok: true, id: auditId };
}

/** Supprime un brouillon. */
export function deleteAudit(ctx: ServiceContext, auditId: string): void {
  guarded(auditId, 'Seul un brouillon peut être supprimé.', () => {
    ctx.repository.deleteDraft(auditId);
  });
}

/**
 * Lance le processus de travail, puis passe l'audit « en cours » (spec 5.2, §5) : l'état est vérifié
 * avant de lancer ; le processus attend lui-même l'état « en cours » avant de commencer.
 */
export function launchAudit(ctx: ServiceContext, auditId: string): void {
  const summary = currentSummary(ctx, auditId);
  if (summary.status !== 'draft' && summary.status !== 'interrupted') {
    throw new AuditActionError(ALREADY_LAUNCHED);
  }
  const running = ctx.repository.listAudits().find((audit) => audit.status === 'running');
  if (running !== undefined) throw runningError(ctx, running);
  let pid: number | null;
  try {
    ({ pid } = ctx.jobRunner.start(auditId));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new AuditActionError(`Impossible de lancer le moteur : ${message}`);
  }
  try {
    guarded(auditId, ALREADY_LAUNCHED, () => ctx.repository.startRun(auditId, { pid }));
  } catch (error) {
    // Lancé entre-temps par une autre requête : le processus ne trouvera pas l'audit « en cours »
    // à son numéro et s'arrêtera ; on l'arrête tout de suite.
    if (pid !== null) ctx.jobRunner.cancel(pid);
    if (error instanceof RunInProgressError) {
      const other = ctx.repository.listAudits().find((a) => a.id === error.runningAuditId);
      if (other !== undefined) throw runningError(ctx, other);
    }
    throw error;
  }
}

function runningError(ctx: ServiceContext, running: StoredAuditSummary): AuditActionError {
  const title = auditTitle(running.name, running.createdAt, ctx.timeZone);
  return new AuditActionError(`Un audit est déjà en cours : ${title}.`, running.id);
}

/**
 * Arrête un audit en cours : l'arrêt est enregistré tout de suite, puis le processus reçoit le signal
 * et ferme son navigateur. Un processus qui démarre ne capte pas encore le signal : il serait tué sans
 * rien enregistrer.
 */
export function cancelAudit(ctx: ServiceContext, auditId: string): void {
  const summary = currentSummary(ctx, auditId);
  const run = summary.status === 'running' ? ctx.repository.getRun(auditId) : null;
  if (run === null) throw new AuditActionError('Cet audit n’est pas en cours.');
  ctx.repository.failRun(auditId, { message: CANCEL_MESSAGE, cancelled: true });
  if (run.pid !== null) ctx.jobRunner.cancel(run.pid);
}

/** Avancement du dernier lancement (route d'avancement, spec 5.2, §6.3). */
export function getAuditProgress(ctx: ServiceContext, auditId: string): AuditProgress {
  const { status } = currentSummary(ctx, auditId);
  const run = ctx.repository.getRun(auditId);
  const base = {
    status,
    statusLabel: AUDIT_STATUS_LABELS[status],
    position: run?.position ?? 0,
    total: run?.total ?? 0,
    url: run?.url ?? null,
  };
  switch (status) {
    case 'draft':
      return { ...base, label: 'Audit pas encore lancé.', finished: false };
    case 'running':
      return {
        ...base,
        label:
          base.position === 0
            ? 'Démarrage…'
            : `Page ${base.position} sur ${base.total} : ${base.url ?? ''}`,
        finished: false,
      };
    case 'interrupted':
      return { ...base, label: run?.message ?? 'Audit interrompu.', finished: true };
    case 'review':
    case 'done':
      return { ...base, label: 'Audit terminé : résultats disponibles.', finished: true };
  }
}
