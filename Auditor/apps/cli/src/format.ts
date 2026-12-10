import {
  PROPOSED_STATUSES,
  PROPOSED_STATUS_LABELS,
  type ProposedStatus,
  type ReportAi,
} from '@a11y-auditor/core';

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
  return PROPOSED_STATUSES.map(
    (status) => `${PROPOSED_STATUS_LABELS[status].many} : ${summary[status]}`,
  ).join('   ');
}
