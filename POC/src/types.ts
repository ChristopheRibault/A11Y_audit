export type Level = 'certain' | 'ai' | 'review';
export type ProposedStatus = 'non_conforme' | 'a_verifier';
export type Source = 'axe' | 'custom' | 'ai' | 'dynamic';

/** Un constat : un problème (ou un doute) sur un élément, rattaché à un critère RGAA. */
export interface Finding {
  id: string;
  criterion: string; // ex. "1.1" ; "?" si la règle n'est pas encore rattachée
  source: Source;
  level: Level; // certain = outil déterministe, ai = proposition IA, review = outil demande une vérification
  status: ProposedStatus;
  message: string;
  selector?: string;
  html?: string;
  reason?: string;
  recommendation?: string;
  helpUrl?: string;
  /** Nom d'un fichier de preuve (capture) situé dans le dossier du rapport. */
  evidence?: string;
}

export interface ImageItem {
  selector: string;
  src: string;
  alt: string | null; // null = attribut absent
  insideLink: boolean;
  context: string;
}

export interface LinkItem {
  selector: string;
  name: string;
  href: string;
  context: string;
}

export interface FieldItem {
  selector: string;
  type: string;
  label: string;
  placeholder: string;
}

export interface HeadingItem {
  level: number;
  text: string;
}

export interface PageData {
  url: string;
  title: string;
  lang: string | null;
  hasDoctype: boolean;
  h1: string | null;
  images: ImageItem[];
  links: LinkItem[];
  fields: FieldItem[];
  headings: HeadingItem[];
}

export type CriterionStatus = 'non_conforme' | 'a_verifier' | 'aucun_probleme_detecte' | 'non_evalue';

export interface CriterionRow {
  criterion: string;
  title: string;
  status: CriterionStatus;
  findings: Finding[];
}

export interface ManualItem {
  criterion: string;
  title: string;
  hint: string;
}

export interface AuditReport {
  url: string;
  date: string;
  aiEnabled: boolean;
  model: string | null;
  page: { title: string; lang: string | null };
  findings: Finding[];
  criteria: CriterionRow[];
  manualChecklist: ManualItem[];
  warnings: string[];
  screenshot: string | null;
}
