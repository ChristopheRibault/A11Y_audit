import type {
  PageReportBody,
  ProposedStatus,
  SampleJsonReport,
  SampleReportPage,
} from '@a11y-auditor/core';
import { describeAi, plural, statusCounts } from './format.ts';

/** Décomptes d'une page, en minuscules : « non conformes 1, à vérifier 0, … ». */
const PAGE_COUNT_LABELS: Record<ProposedStatus, string> = {
  non_conforme: 'non conformes',
  a_verifier: 'à vérifier',
  aucun_probleme_detecte: 'aucun problème',
  non_applicable: 'non applicables',
  non_evalue: 'non évalués',
};

function header(report: SampleJsonReport): string {
  const { pageCount, auditedPages, failedPages } = report.sample;
  const audited = plural(auditedPages, 'auditée');
  const details =
    failedPages > 0
      ? `${audited}, ${failedPages} non auditable${failedPages > 1 ? 's' : ''}`
      : audited;
  return `Pré-audit RGAA ${report.rgaaVersion} d'un échantillon de ${plural(pageCount, 'page')} (${details})`;
}

/** « 1.1 (page-1, page-3 ; 12 constats), 8.3 (…) », ou « aucun ». */
function listCriteria(report: SampleJsonReport, status: ProposedStatus): string {
  const selected = report.sample.verdicts.filter((v) => v.proposedStatus === status);
  if (selected.length === 0) return 'aucun';
  return selected
    .map(
      (v) =>
        `${v.criterion} (${v.pages[status].join(', ')} ; ${plural(v.findingCount, 'constat')})`,
    )
    .join(', ');
}

function pageLine({ id, label, requestedUrl, report }: SampleReportPage): string {
  const name = label === null ? id : `${id} « ${label} »`;
  if ('error' in report)
    return `  ${name} ${requestedUrl} : non auditable : ${report.error.message}`;
  const counts = (Object.keys(PAGE_COUNT_LABELS) as ProposedStatus[])
    .map((status) => `${PAGE_COUNT_LABELS[status]} ${report.summary[status]}`)
    .join(', ');
  return `  ${name} ${requestedUrl} : ${counts}`;
}

/** Avertissements d'une page : collecte, détecteurs (et leurs échecs), agrégation. */
function pageWarnings(id: string, report: PageReportBody): string[] {
  return [
    ...report.page.warnings.map((w) => `${id} collecte : ${w}`),
    ...report.detectors.flatMap((run) => [
      ...run.warnings.map((w) => `${id} ${run.detector} : ${w}`),
      ...(run.outcome === 'failed'
        ? [`${id} ${run.detector} en échec : ${run.error.message}`]
        : []),
    ]),
    ...report.warnings.map((w) => `${id} agrégation : ${w}`),
  ];
}

/** Résumé en français d'un rapport d'échantillon, pour la sortie standard. */
export function formatSampleSummary(
  report: SampleJsonReport,
  options: { aiDisabled?: string } = {},
): string {
  const lines = [
    header(report),
    report.notice,
    '',
    statusCounts(report.sample.summary),
    `Non conformes : ${listCriteria(report, 'non_conforme')}`,
    `À vérifier : ${listCriteria(report, 'a_verifier')}`,
    describeAi(report.ai, options.aiDisabled),
    '',
    'Pages :',
    ...report.pages.map(pageLine),
  ];
  const warnings = [
    ...report.sample.warnings.map((w) => `échantillon : ${w}`),
    ...report.pages.flatMap((page) =>
      'error' in page.report ? [] : pageWarnings(page.id, page.report),
    ),
  ];
  if (warnings.length > 0) {
    lines.push('', 'Avertissements :', ...warnings.map((w) => `  - ${w}`));
  }
  return `${lines.join('\n')}\n`;
}
