import styles from './SiteFooter.module.css';

export function SiteFooter() {
  return (
    <footer className={styles['footer']}>
      <p className={styles['inner']}>A11Y Auditor : outil de pré-audit selon le RGAA 4.1.2.</p>
    </footer>
  );
}
