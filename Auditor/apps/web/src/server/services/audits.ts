import {
  PROPOSED_STATUSES,
  PROPOSED_STATUS_LABELS,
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
  /** « 3 pages (2 auditées, 1 non auditable) » ou « 2 pages ». */
  pagesLabel: string;
  progress: Progress;
  /** « À relire » en 5.1. */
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

export interface AuditOverview {
  id: string;
  title: string;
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

/** État d'un audit en 5.1 : la saisie arrive en 5.3. */
const STATUS_TO_REVIEW = 'À relire';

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
    pagesLabel: pagesLabel(summary.pageCount, summary.failedPages),
    progress: progress(summary.decidedCount, summary.verdictCount),
    statusLabel: STATUS_TO_REVIEW,
  };
}

function overviewPage(page: StoredPage): OverviewPage {
  const { planned, audit } = page;
  const base: OverviewPageBase = {
    id: page.id,
    title: planned.label ?? (audit.ok ? audit.snapshot.title : null) ?? planned.url,
    url: planned.url,
    typeLabel: planned.type === undefined ? null : PAGE_TYPE_LABELS[planned.type],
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

/** Audits de la base, du plus récent au plus ancien. */
export function listAudits(ctx: ServiceContext): AuditListItem[] {
  return ctx.repository.listAudits().map((summary) => listItem(summary, ctx.timeZone));
}

/** Vue d'ensemble d'un audit ; `AuditNotFoundError` s'il est inconnu. */
export function getAuditOverview(ctx: ServiceContext, auditId: string): AuditOverview {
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
