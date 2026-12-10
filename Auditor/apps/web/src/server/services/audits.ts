import {
  PROPOSED_STATUSES,
  PROPOSED_STATUS_LABELS,
  pageIdOf,
  type AuditStatus,
  type PlannedPage,
  type StoredAudit,
  type PageType,
  type ProposedStatus,
  type StoredAuditSummary,
  type StoredPage,
} from '@a11y-auditor/core/store';
import type { ServiceContext } from '../context.ts';
import { aiLabel, auditTitle, formatDateTime, pagesLabel, progressLabel } from './format.ts';

/** Audit inconnu de la base. */
export class AuditNotFoundError extends Error {
  constructor(auditId: string) {
    super(`Audit introuvable : ${auditId}`);
    this.name = 'AuditNotFoundError';
  }
}

export interface Progress {
  decided: number;
  total: number;
  /** « 2 critères décidés sur 212 ». */
  label: string;
}

export interface AuditListItem {
  id: string;
  /** Nom de l'audit, sinon « Audit du 10 décembre 2026 ». */
  title: string;
  href: string;
  /** « 10 décembre 2026 à 13:00 ». */
  dateLabel: string;
  /** « 3 pages (2 auditées, 1 non auditable) », « 2 pages » ; sans résultats : « 2 pages prévues ». */
  pagesLabel: string;
  progress: Progress;
  /** « Brouillon », « En cours »… */
  statusLabel: string;
}

export interface StatusCount {
  status: ProposedStatus;
  label: string;
  count: number;
}

interface OverviewPageBase {
  id: string;
  /** Libellé, sinon titre du document, sinon adresse. */
  title: string;
  /** Adresse demandée, affichée en texte. */
  url: string;
  typeLabel: string | null;
  /** Ensemble de pages, s'il a été donné dans le plan. */
  group: string | null;
}

export type OverviewPage =
  | (OverviewPageBase & { auditable: true; proposals: StatusCount[] })
  | (OverviewPageBase & { auditable: false; failure: string });

/** Page prévue (brouillon, audit en cours ou interrompu) : pas encore de résultat. */
export interface PlannedPageView {
  /** `page-1`… */
  id: string;
  /** Libellé, sinon adresse. */
  title: string;
  url: string;
  typeLabel: string | null;
}

/** Dernier lancement, tel qu'affiché. */
export interface RunView {
  /** « 10 décembre 2026 à 13:00 ». */
  startedLabel: string;
  /** Message d'échec ou d'arrêt ; `null` sinon. */
  message: string | null;
}

/** Actions proposées selon l'état (spec 5.2, §6.2). */
export interface AuditActions {
  launch: boolean;
  /** « Relancer » plutôt que « Lancer » (audit interrompu). */
  relaunch: boolean;
  edit: boolean;
  delete: boolean;
  cancel: boolean;
}

export interface AuditOverview {
  id: string;
  title: string;
  status: AuditStatus;
  /** « Brouillon », « En cours », « Interrompu », « À relire », « Terminé ». */
  statusLabel: string;
  auditor: string | null;
  /** Pages prévues, tant que l'audit n'a pas de résultats ; vide ensuite. */
  plannedPages: PlannedPageView[];
  run: RunView | null;
  actions: AuditActions;
  dateLabel: string;
  rgaaVersion: string;
  /** « @a11y-auditor/core 0.0.0 ». */
  engineLabel: string;
  /** « fake mini, 0,0123 $ dépensés sur 1 $ » ou « Non utilisée ». */
  aiLabel: string;
  warnings: string[];
  progress: Progress;
  /** Propositions de l'outil pour l'échantillon, une ligne par statut. */
  proposals: StatusCount[];
  pages: OverviewPage[];
}

export const PAGE_TYPE_LABELS: Readonly<Record<PageType, string>> = {
  accueil: 'Accueil',
  contact: 'Contact',
  'mentions-legales': 'Mentions légales',
  accessibilite: 'Accessibilité',
  'plan-du-site': 'Plan du site',
  aide: 'Aide',
  authentification: 'Authentification',
  autre: 'Autre',
};

/** Libellés des états d'un audit (spec 5.2, §4). */
export const AUDIT_STATUS_LABELS: Readonly<Record<AuditStatus, string>> = {
  draft: 'Brouillon',
  running: 'En cours',
  interrupted: 'Interrompu',
  review: 'À relire',
  done: 'Terminé',
};

/** L'audit a-t-il des résultats enregistrés ? Avant : pages prévues seulement. */
const hasResults = (status: AuditStatus): boolean => status === 'review' || status === 'done';

/** Progression d'un audit sans résultats. */
const NO_PROGRESS: Progress = { decided: 0, total: 0, label: '—' };

const progress = (decided: number, total: number): Progress => ({
  decided,
  total,
  label: progressLabel(decided, total),
});

/** Les cinq statuts dans l'ordre d'affichage, zéros compris. */
function countByStatus(statuses: readonly ProposedStatus[]): StatusCount[] {
  return PROPOSED_STATUSES.map((status) => ({
    status,
    label: PROPOSED_STATUS_LABELS[status].one,
    count: statuses.filter((s) => s === status).length,
  }));
}

function listItem(summary: StoredAuditSummary, timeZone: string): AuditListItem {
  return {
    id: summary.id,
    title: auditTitle(summary.name, summary.createdAt, timeZone),
    href: `/audits/${summary.id}`,
    dateLabel: formatDateTime(summary.createdAt, timeZone),
    ...(hasResults(summary.status)
      ? {
          pagesLabel: pagesLabel(summary.pageCount, summary.failedPages),
          progress: progress(summary.decidedCount, summary.verdictCount),
        }
      : { pagesLabel: plannedPagesLabel(summary.pageCount), progress: NO_PROGRESS }),
    statusLabel: AUDIT_STATUS_LABELS[summary.status],
  };
}

/** « 1 page prévue », « 2 pages prévues ». */
function plannedPagesLabel(count: number): string {
  const s = count > 1 ? 's' : '';
  return `${count} page${s} prévue${s}`;
}

const typeLabelOf = (planned: PlannedPage): string | null =>
  planned.type === undefined ? null : PAGE_TYPE_LABELS[planned.type];

function plannedPageView(planned: PlannedPage, index: number): PlannedPageView {
  return {
    id: pageIdOf(index),
    title: planned.label ?? planned.url,
    url: planned.url,
    typeLabel: typeLabelOf(planned),
  };
}

function actionsOf(status: AuditStatus): AuditActions {
  return {
    launch: status === 'draft',
    relaunch: status === 'interrupted',
    edit: status === 'draft' || status === 'interrupted',
    delete: status === 'draft',
    cancel: status === 'running',
  };
}

function runView(ctx: ServiceContext, audit: StoredAudit): RunView | null {
  const run = ctx.repository.getRun(audit.id);
  if (run === null) return null;
  return { startedLabel: formatDateTime(run.startedAt, ctx.timeZone), message: run.message };
}

function overviewPage(page: StoredPage): OverviewPage {
  const { planned, audit } = page;
  const base: OverviewPageBase = {
    id: page.id,
    title: planned.label ?? (audit.ok ? audit.snapshot.title : null) ?? planned.url,
    url: planned.url,
    typeLabel: typeLabelOf(planned),
    group: planned.group ?? null,
  };
  return audit.ok
    ? {
        ...base,
        auditable: true,
        proposals: countByStatus(audit.aggregation.verdicts.map((v) => v.proposedStatus)),
      }
    : { ...base, auditable: false, failure: audit.error.message };
}

/** Audits de la base, du plus récent au plus ancien ; un lancement sans nouvelles est d'abord clos. */
export function listAudits(ctx: ServiceContext): AuditListItem[] {
  ctx.repository.expireStaleRuns();
  return ctx.repository.listAudits().map((summary) => listItem(summary, ctx.timeZone));
}

/** Vue d'ensemble d'un audit ; `AuditNotFoundError` s'il est inconnu. */
export function getAuditOverview(ctx: ServiceContext, auditId: string): AuditOverview {
  ctx.repository.expireStaleRuns();
  const audit = ctx.repository.getAudit(auditId);
  if (audit === null) throw new AuditNotFoundError(auditId);
  let decided = 0;
  let total = 0;
  for (const page of audit.pages) {
    if (!page.audit.ok) continue;
    total += page.audit.aggregation.verdicts.length;
    decided += Object.keys(page.finalStatuses).length;
  }
  return {
    id: audit.id,
    title: auditTitle(audit.name, audit.createdAt, ctx.timeZone),
    status: audit.status,
    statusLabel: AUDIT_STATUS_LABELS[audit.status],
    auditor: audit.auditor,
    plannedPages: hasResults(audit.status) ? [] : audit.plan.pages.map(plannedPageView),
    run: runView(ctx, audit),
    actions: actionsOf(audit.status),
    dateLabel: formatDateTime(audit.createdAt, ctx.timeZone),
    rgaaVersion: audit.rgaaVersion,
    engineLabel: `${audit.engine.name} ${audit.engine.version}`,
    aiLabel: aiLabel(audit.ai),
    warnings: audit.warnings,
    progress: progress(decided, total),
    proposals: countByStatus(audit.aggregation.verdicts.map((v) => v.proposedStatus)),
    pages: audit.pages.map(overviewPage),
  };
}
