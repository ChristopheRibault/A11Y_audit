import styles from './SkipLink.module.css';

/** Identifiant de la zone principale, cible du lien d'évitement. */
export const MAIN_ID = 'contenu';

/** Premier élément de la page : masqué jusqu'à ce qu'il reçoive le focus. */
export function SkipLink() {
  return (
    <a href={`#${MAIN_ID}`} className={styles['skip']}>
      Aller au contenu
    </a>
  );
}
