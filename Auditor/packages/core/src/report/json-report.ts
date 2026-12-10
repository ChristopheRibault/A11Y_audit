import type { CriterionVerdict, PageAggregation } from '../aggregate/index.ts';
import type { CollectError, PageSnapshot } from '../collect/index.ts';
import {
  proposedStatusSchema,
  type DetectorRun,
  type Finding,
  type ProposedStatus,
} from '../model/index.ts';
import type { RgaaReferential } from '../referential/index.ts';

export const JSON_REPORT_FORMAT = 'a11y-auditor/page-audit';
export const JSON_REPORT_FORMAT_VERSION = 1;
export const REPORT_NOTICE =
  'Pré-audit automatique : propositions à valider par un auditeur, pas un audit officiel.';

interface ReportHeader {
  format: typeof JSON_REPORT_FORMAT;
  formatVersion: typeof JSON_REPORT_FORMAT_VERSION;
  notice: string;
  engine: { name: string; version: string };
  rgaaVersion: string;
  ai: ReportAi | null;
}

/** Exécution d'un détecteur, sans ses constats (rangés sous les verdicts). */
export type ReportDetectorRun = Omit<DetectorRun, 'outcome' | 'result' | 'error'> &
  (
    | { outcome: 'succeeded'; warnings: string[] }
    | { outcome: 'failed'; warnings: string[]; error: { message: string } }
  );

export type ReportVerdict = CriterionVerdict & { title: string };

export type ReportPage = Omit<PageSnapshot, 'dom' | 'screenshot'>;

export type AuditedPageReport = ReportHeader & {
  page: ReportPage;
  detectors: ReportDetectorRun[];
  summary: Record<ProposedStatus, number>;
  verdicts: ReportVerdict[];
  unmapped: Finding[];
  warnings: string[];
};

export type NotAuditablePageReport = ReportHeader & {
  page: { requestedUrl: string };
  error: CollectError;
};

export type JsonReport = AuditedPageReport | NotAuditablePageReport;

/** Usage de l'IA pendant l'audit ; `null` : IA non utilisée. */
export interface ReportAi {
  provider: string;
  model: string;
  spentUsd: number;
  maxUsd: number;
}

export interface ReportInfo {
  engine: { name: string; version: string };
  referential: RgaaReferential;
  /** Défaut `null` (IA non utilisée). */
  ai?: ReportAi | null;
}

/** Métadonnées de l'instantané, champ par champ (ordre fixe) : ni DOM ni capture. */
function toReportPage(snapshot: ReportPage): ReportPage {
  return {
    requestedUrl: snapshot.requestedUrl,
    finalUrl: snapshot.finalUrl,
    status: snapshot.status,
    contentType: snapshot.contentType,
    doctype: snapshot.doctype,
    lang: snapshot.lang,
    title: snapshot.title,
    viewport: snapshot.viewport,
    browser: snapshot.browser,
    collectedAt: snapshot.collectedAt,
    durationMs: snapshot.durationMs,
    warnings: snapshot.warnings,
  };
}

function toReportRun(run: DetectorRun): ReportDetectorRun {
  const base = {
    detector: run.detector,
    detectorVersion: run.detectorVersion,
    criteria: run.criteria,
    startedAt: run.startedAt,
    durationMs: run.durationMs,
  };
  return run.outcome === 'succeeded'
    ? { ...base, outcome: 'succeeded', warnings: run.result.warnings }
    : { ...base, outcome: 'failed', warnings: [], error: run.error };
}

function toReportVerdict(verdict: CriterionVerdict, referential: RgaaReferential): ReportVerdict {
  return {
    criterion: verdict.criterion,
    title: referential.get(verdict.criterion).title,
    proposedStatus: verdict.proposedStatus,
    findings: verdict.findings,
    coveredBy: verdict.coveredBy,
    failedDetectors: verdict.failedDetectors,
    notApplicableBy: verdict.notApplicableBy,
  };
}

function summarize(verdicts: readonly CriterionVerdict[]): Record<ProposedStatus, number> {
  const summary = Object.fromEntries(proposedStatusSchema.options.map((s) => [s, 0])) as Record<
    ProposedStatus,
    number
  >;
  for (const { proposedStatus } of verdicts) summary[proposedStatus]++;
  return summary;
}

/** Résultat de l'audit d'une page → rapport JSON (format 1). Pur ; champs dans un ordre fixe. */
/**
 * Ce que lit le rapport d'une page : un audit en mémoire (`PageAudit`) ou relu de la base
 * (spec 4.3), sans DOM ni capture.
 */
export type ReportablePageAudit =
  | { ok: true; snapshot: ReportPage; runs: readonly DetectorRun[]; aggregation: PageAggregation }
  | { ok: false; requestedUrl: string; error: CollectError };

export function buildJsonReport(audit: ReportablePageAudit, info: ReportInfo): JsonReport {
  const header: ReportHeader = {
    format: JSON_REPORT_FORMAT,
    formatVersion: JSON_REPORT_FORMAT_VERSION,
    notice: REPORT_NOTICE,
    engine: info.engine,
    rgaaVersion: info.referential.version,
    ai: info.ai ?? null,
  };
  if (!audit.ok) {
    return { ...header, page: { requestedUrl: audit.requestedUrl }, error: audit.error };
  }
  const { verdicts, unmapped, warnings } = audit.aggregation;
  return {
    ...header,
    page: toReportPage(audit.snapshot),
    detectors: audit.runs.map(toReportRun),
    summary: summarize(verdicts),
    verdicts: verdicts.map((verdict) => toReportVerdict(verdict, info.referential)),
    unmapped,
    warnings,
  };
}
