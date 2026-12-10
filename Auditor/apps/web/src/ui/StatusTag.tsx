import { PROPOSED_STATUS_LABELS, type ProposedStatus } from '@a11y-auditor/core/store';
import styles from './StatusTag.module.css';

export interface StatusTagProps {
  status: ProposedStatus;
}

/** Statut proposé en toutes lettres (jamais la seule couleur). */
export function StatusTag({ status }: StatusTagProps) {
  return (
    <span className={styles['tag']} data-status={status}>
      {PROPOSED_STATUS_LABELS[status].one}
    </span>
  );
}
