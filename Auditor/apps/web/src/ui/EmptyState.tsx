import type { ReactNode } from 'react';
import styles from './EmptyState.module.css';

/** État vide ou explicatif : titre de niveau 2 et explication. */
export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={styles['empty']} aria-labelledby="etat-titre">
      <h2 id="etat-titre">{title}</h2>
      {children}
    </section>
  );
}
