import type { ProposedStatus, ReportAi } from '@a11y-auditor/core';

export const STATUS_LABELS: Record<ProposedStatus, string> = {
  non_conforme: 'Non conformes',
  a_verifier: 'À vérifier',
  aucun_probleme_detecte: 'Aucun problème détecté',
  non_applicable: 'Non applicables',
  non_evalue: 'Non évalués',
};

export function plural(count: number, word: string): string {
  return `${count} ${word}${count > 1 ? 's' : ''}`;
}

/** Montant en dollars : quatre décimales au plus, virgule décimale. */
function dollars(amount: number): string {
  return `${amount.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} $`;
}

/** Ligne IA : dépense, ou raison de la désactivation. */
export function describeAi(ai: ReportAi | null, aiDisabled: string | undefined): string {
  if (ai !== null) {
    return `IA : ${ai.provider} ${ai.model}, ${dollars(ai.spentUsd)} dépensés sur ${dollars(ai.maxUsd)}.`;
  }
  return aiDisabled === undefined ? 'IA : non utilisée.' : `IA : désactivée (${aiDisabled}).`;
}

/** « Non conformes : 1   À vérifier : 0   … » */
export function statusCounts(summary: Record<ProposedStatus, number>): string {
  return (Object.keys(STATUS_LABELS) as ProposedStatus[])
    .map((status) => `${STATUS_LABELS[status]} : ${summary[status]}`)
    .join('   ');
}
