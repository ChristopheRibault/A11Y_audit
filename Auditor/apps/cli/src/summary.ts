import type { AuditedPageReport, ProposedStatus, ReportVerdict } from '@a11y-auditor/core';

const STATUS_LABELS: Record<ProposedStatus, string> = {
  non_conforme: 'Non conformes',
  a_verifier: 'À vérifier',
  aucun_probleme_detecte: 'Aucun problème détecté',
  non_applicable: 'Non applicables',
  non_evalue: 'Non évalués',
};

function plural(count: number, word: string): string {
  return `${count} ${word}${count > 1 ? 's' : ''}`;
}

/** « 1.1 (6 constats), 8.3 (1 constat) », ou « aucun ». */
function listCriteria(verdicts: readonly ReportVerdict[], status: ProposedStatus): string {
  const selected = verdicts.filter((v) => v.proposedStatus === status);
  if (selected.length === 0) return 'aucun';
  return selected.map((v) => `${v.criterion} (${plural(v.findings.length, 'constat')})`).join(', ');
}

function describeDetectors(report: AuditedPageReport): string {
  return report.detectors
    .map((run) => {
      const outcome = run.outcome === 'succeeded' ? 'réussi' : `en échec : ${run.error.message}`;
      return `${run.detector} ${run.detectorVersion}, ${outcome} (${run.durationMs} ms)`;
    })
    .join(' ; ');
}

function collectWarnings(report: AuditedPageReport): string[] {
  return [
    ...report.page.warnings.map((w) => `collecte : ${w}`),
    ...report.detectors.flatMap((run) => run.warnings.map((w) => `${run.detector} : ${w}`)),
    ...report.warnings.map((w) => `agrégation : ${w}`),
  ];
}

/** Montant en dollars : quatre décimales au plus, virgule décimale. */
function dollars(amount: number): string {
  return `${amount.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} $`;
}

function describeAi(report: AuditedPageReport, aiDisabled: string | undefined): string {
  const { ai } = report;
  if (ai !== null) {
    return `IA : ${ai.provider} ${ai.model}, ${dollars(ai.spentUsd)} dépensés sur ${dollars(ai.maxUsd)}.`;
  }
  return aiDisabled === undefined ? 'IA : non utilisée.' : `IA : désactivée (${aiDisabled}).`;
}

/**
 * Résumé en français d'un rapport de page auditée, pour la sortie standard.
 * `aiDisabled` : raison de la désactivation de l'IA, citée dans le résumé.
 */
export function formatSummary(
  report: AuditedPageReport,
  options: { aiDisabled?: string } = {},
): string {
  const { page } = report;
  const target =
    page.finalUrl === page.requestedUrl
      ? page.requestedUrl
      : `${page.requestedUrl} → ${page.finalUrl}`;
  const title = page.title === null || page.title === '' ? 'sans titre' : `« ${page.title} »`;
  const counts = (Object.keys(STATUS_LABELS) as ProposedStatus[])
    .map((status) => `${STATUS_LABELS[status]} : ${report.summary[status]}`)
    .join('   ');

  const lines = [
    `Pré-audit RGAA ${report.rgaaVersion} : ${target} (${title})`,
    report.notice,
    '',
    counts,
    `Non conformes : ${listCriteria(report.verdicts, 'non_conforme')}`,
    `À vérifier : ${listCriteria(report.verdicts, 'a_verifier')}`,
    `Constats non rattachés : ${report.unmapped.length}`,
    describeAi(report, options.aiDisabled),
    `Détecteurs : ${describeDetectors(report)}`,
  ];
  const warnings = collectWarnings(report);
  if (warnings.length > 0) {
    lines.push('', 'Avertissements :', ...warnings.map((w) => `  - ${w}`));
  }
  return `${lines.join('\n')}\n`;
}
