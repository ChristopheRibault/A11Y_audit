import styles from './SiteHeader.module.css';

/** En-tête commun : nom de l'outil (lien vers l'accueil) et rappel permanent « pré-audit ». */
export function SiteHeader() {
  return (
    <header className={styles['header']}>
      <div className={styles['inner']}>
        <a href="/" className={styles['brand']}>
          A11Y Auditor
        </a>
        <p className={styles['reminder']}>
          Pré-audit automatique : propositions à valider par un auditeur, pas un audit officiel.
        </p>
      </div>
    </header>
  );
}
