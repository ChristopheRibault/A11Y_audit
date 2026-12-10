import type { CollectError } from '../collect/index.ts';
import type { PageType, PlannedPage, SampleAggregation, SampleVerdict } from '../sample/index.ts';
import {
  REPORT_NOTICE,
  buildJsonReport,
  type AuditedPageReport,
  type ReportAi,
  type ReportInfo,
  type ReportablePageAudit,
} from './json-report.ts';

/** Ce que lit le rapport d'échantillon : un `SampleAudit` en mémoire ou un audit relu de la base (spec 4.3). */
export interface ReportableSampleAudit {
  pages: readonly { id: string; planned: PlannedPage; audit: ReportablePageAudit }[];
  aggregation: SampleAggregation;
  warnings: string[];
}

export const SAMPLE_REPORT_FORMAT = 'a11y-auditor/sample-audit';
export const SAMPLE_REPORT_FORMAT_VERSION = 1;

/** Rapport d'une page sans son en-tête (format, avertissement, moteur, version, IA). */
export type PageReportBody = Pick<
  AuditedPageReport,
  'page' | 'detectors' | 'summary' | 'verdicts' | 'unmapped' | 'warnings'
>;

export interface SampleReportPage {
  id: string;
  label: string | null;
  type: PageType | null;
  requestedUrl: string;
  report: PageReportBody | { error: CollectError };
}

export type SampleReportVerdict = Pick<SampleVerdict, 'criterion'> & { title: string } & Omit<
    SampleVerdict,
    'criterion'
  >;

export interface SampleJsonReport {
  format: typeof SAMPLE_REPORT_FORMAT;
  formatVersion: typeof SAMPLE_REPORT_FORMAT_VERSION;
  notice: string;
  engine: { name: string; version: string };
  rgaaVersion: string;
  ai: ReportAi | null;
  sample: {
    pageCount: number;
    auditedPages: number;
    failedPages: number;
    summary: SampleAggregation['summary'];
    verdicts: SampleReportVerdict[];
    warnings: string[];
  };
  pages: SampleReportPage[];
}

/** Rapport de la page sans son en-tête : le rapport de page, construit une seule fois. */
function toPageReport(
  { id, planned, audit }: ReportableSampleAudit['pages'][number],
  info: ReportInfo,
): SampleReportPage {
  const single = buildJsonReport(audit, info);
  const report: SampleReportPage['report'] =
    'error' in single
      ? { error: single.error }
      : {
          page: single.page,
          detectors: single.detectors,
          summary: single.summary,
          verdicts: single.verdicts,
          unmapped: single.unmapped,
          warnings: single.warnings,
        };
  return {
    id,
    label: planned.label ?? null,
    type: planned.type ?? null,
    requestedUrl: planned.url,
    report,
  };
}

/** Audit d'un échantillon → rapport JSON (format `sample-audit`, version 1). Pur ; ordre des champs fixe. */
export function buildSampleJsonReport(
  audit: ReportableSampleAudit,
  info: ReportInfo,
): SampleJsonReport {
  const { aggregation } = audit;
  return {
    format: SAMPLE_REPORT_FORMAT,
    formatVersion: SAMPLE_REPORT_FORMAT_VERSION,
    notice: REPORT_NOTICE,
    engine: info.engine,
    rgaaVersion: info.referential.version,
    ai: info.ai ?? null,
    sample: {
      pageCount: audit.pages.length,
      auditedPages: aggregation.auditedPages,
      failedPages: aggregation.failedPages,
      summary: aggregation.summary,
      verdicts: aggregation.verdicts.map((verdict) => ({
        criterion: verdict.criterion,
        title: info.referential.get(verdict.criterion).title,
        proposedStatus: verdict.proposedStatus,
        pages: verdict.pages,
        findingCount: verdict.findingCount,
      })),
      warnings: audit.warnings,
    },
    pages: audit.pages.map((page) => toPageReport(page, info)),
  };
}
