import styles from './Breadcrumb.module.css';

export interface BreadcrumbItem {
  label: string;
  /** Absent : page courante. */
  href?: string;
}

/** Fil d'Ariane : `nav` nommée, liste ordonnée, page courante marquée et sans lien. */
export function Breadcrumb({ items }: { items: BreadcrumbItem[] }) {
  return (
    <nav aria-label="Fil d’Ariane" className={styles['breadcrumb']}>
      <ol>
        {items.map((item) =>
          item.href === undefined ? (
            <li key={item.label} aria-current="page">
              {item.label}
            </li>
          ) : (
            <li key={item.label}>
              <a href={item.href}>{item.label}</a>
            </li>
          ),
        )}
      </ol>
    </nav>
  );
}
