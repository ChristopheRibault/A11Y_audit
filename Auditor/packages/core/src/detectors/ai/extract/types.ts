/** Élément extrait : `excerpt` peut partir vers le LLM ; `element` reste local (preuve). */
export interface Extracted<T> {
  /** `img-1`, `lnk-3`, `fld-2` : seul lien entre un jugement et l'élément. */
  id: string;
  excerpt: T;
  /** Preuves locales, jamais envoyées. */
  element: { selectors: string[]; html: string; count: number };
}

export interface ImageExcerpt {
  kind: 'img' | 'input-image' | 'area' | 'svg' | 'role-img';
  /** Nom accessible. */
  alternative: string;
  /** Nom du fichier décodé, sans chemin ni requête ; `null` pour une image `data:` ou sans fichier. */
  fileName: string | null;
  context: string;
  heading: string | null;
  /** Intitulé du lien qui contient l'image. */
  link: string | null;
  /** `figcaption` de la `figure` qui contient l'image. */
  caption: string | null;
}

export interface LinkExcerpt {
  /** Intitulé (nom accessible). */
  name: string;
  /** Adresse absolue ; vide pour un `role=link` sans adresse. */
  href: string;
  context: string;
  heading: string | null;
  /** En-têtes de la cellule qui contient le lien. */
  tableHeaders: string | null;
}

export interface FieldExcerpt {
  /** `input[email]`, `select`, `textarea`, `[role=combobox]`… */
  control: string;
  /** Étiquette (nom accessible), sans valeur de champ. */
  name: string;
  /** Texte des `label` associés. */
  visibleLabel: string | null;
  placeholder: string | null;
  /** Légende du groupe qui contient le champ. */
  group: string | null;
  /** Description accessible. */
  description: string | null;
  /** Nom du formulaire, sinon titre qui le précède ; `null` hors formulaire. */
  form: string | null;
  heading: string | null;
  required: boolean;
}

/** Contexte de la page et du site, envoyé une fois par demande. */
export interface PageContext {
  url: string;
  host: string;
  siteName: string | null;
  description: string | null;
  title: string | null;
  lang: string | null;
  outline: { level: 1 | 2 | 3; text: string }[];
  outlineTotal: number;
}

export interface PageExcerpts {
  images: Extracted<ImageExcerpt>[];
  links: Extracted<LinkExcerpt>[];
  fields: Extracted<FieldExcerpt>[];
  page: PageContext;
  /** Éléments relevés dans la page, avant dédoublonnage et limite. */
  totals: { images: number; links: number; fields: number };
  warnings: string[];
}

/** Élément relevé dans la page, avant la sélection. */
export interface RawItem<T> {
  excerpt: T;
  element: { selector: string; html: string };
}

/** Relevé brut : textes non coupés, adresses complètes, sans identifiant ni dédoublonnage. */
export interface RawPageExcerpts {
  images: RawItem<ImageExcerpt>[];
  links: RawItem<LinkExcerpt>[];
  fields: RawItem<FieldExcerpt>[];
  page: PageContext;
  /** Éléments relevés, avant la borne de 500 par famille. */
  counts: { images: number; links: number; fields: number };
  warnings: string[];
}

export interface SelectOptions {
  /** Défaut 40. */
  maxPerFamily?: number;
}
