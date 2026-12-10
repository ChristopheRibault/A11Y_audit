import type { CriterionId, DetectorContext, DetectorResult } from '../model/index.ts';
import type { PageType } from './plan.ts';

/** Ensemble des pages sans `group` dans le plan. */
export const DEFAULT_PAGE_GROUP = 'site';

/** Données relevées sur une page de l'échantillon, avec ce que le plan en dit. */
export interface SamplePageData<T> {
  id: string;
  /** Adresse finale de la page. */
  url: string;
  type?: PageType;
  group: string;
  data: T;
}

/** Résultat de l'analyse pour une page : critères réellement évalués sur elle, et constats. */
export interface SamplePageOutcome {
  criteria: CriterionId[];
  result: DetectorResult;
}

export interface SampleAnalysis {
  /** Par identifiant de page. */
  pages: Record<string, SamplePageOutcome>;
  warnings: string[];
}

/**
 * Détecteur d'échantillon (spec 4.2 §4) : relève des données sur chaque page, puis compare toutes
 * les pages relevées. Ses constats sont rangés sous la page qu'ils concernent.
 */
export interface SampleDetector<T = unknown> {
  id: string;
  version: string;
  /** Critères qu'il peut évaluer : couverture d'une exécution en échec. */
  criteria: CriterionId[];
  /** Délai propre du relevé, en millisecondes. */
  timeoutMs?: number;
  /** Relevé sur la page du collecteur, sans la modifier. */
  collect(ctx: DetectorContext): Promise<T>;
  /** Comparaison des pages relevées. Pure. */
  analyze(pages: SamplePageData<T>[]): SampleAnalysis;
}
