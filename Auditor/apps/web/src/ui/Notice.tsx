import type { ReactNode } from 'react';
import styles from './Notice.module.css';

/** Encadré d'information (rappel « pré-audit », explications). */
export function Notice({ children }: { children: ReactNode }) {
  return <div className={styles['notice']}>{children}</div>;
}
