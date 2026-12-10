import type { Page } from 'playwright-core';
import { z } from 'zod';
import type { ArtifactStore } from '../artifacts/artifact-store.ts';
import type { PageSnapshot } from '../collect/types.ts';
import { criterionIdSchema, findingSchema, type CriterionId } from './finding.ts';

export const detectorKindSchema = z.enum(['static', 'dynamic', 'ai']);
export type DetectorKind = z.infer<typeof detectorKindSchema>;

export const detectorResultSchema = z.strictObject({
  findings: z.array(findingSchema),
  /** Critères pour lesquels la page ne contient aucun élément concerné (base de la proposition « non applicable »). */
  notApplicable: z.array(criterionIdSchema),
  warnings: z.array(z.string()),
});
export type DetectorResult = z.infer<typeof detectorResultSchema>;

const nonEmpty = z.string().min(1);

const runBase = {
  detector: nonEmpty,
  detectorVersion: nonEmpty,
  /** Couverture déclarée par le détecteur au moment de l'exécution. */
  criteria: z.array(criterionIdSchema),
  startedAt: z.iso.datetime(),
  durationMs: z.int().nonnegative(),
};

/** Trace d'une exécution d'un détecteur sur une page. Un échec rend ses critères « non évalué ». */
export const detectorRunSchema = z.discriminatedUnion('outcome', [
  z.strictObject({
    ...runBase,
    outcome: z.literal('succeeded'),
    result: detectorResultSchema,
  }),
  z.strictObject({
    ...runBase,
    outcome: z.literal('failed'),
    error: z.strictObject({ message: nonEmpty }),
  }),
]);
export type DetectorRun = z.infer<typeof detectorRunSchema>;

/** Ce que reçoit un détecteur. Complété par les étapes suivantes : client LLM (3.1). */
export interface DetectorContext {
  /** URL finale de la page auditée (après redirections). */
  url: string;
  /**
   * Page vivante. Détecteur statique : la page du collecteur, qu'il ne modifie pas.
   * Détecteur dynamique : une page neuve, rechargée à l'URL finale, à lui seul (fermée après lui).
   */
  page: Page;
  /** Instantané relevé par le collecteur (doctype, DOM rendu, titre…). */
  snapshot: PageSnapshot;
  /** Fichiers de preuve du détecteur (captures), clés préfixées par son id. */
  artifacts: ArtifactStore;
}

export interface Detector {
  /** Identifiant : "axe", "keyboard", "ai-text"… */
  id: string;
  /** Version du détecteur ou de l'outil sous-jacent, enregistrée avec chaque exécution. */
  version: string;
  kind: DetectorKind;
  /** Critères que ce détecteur peut évaluer : un critère absent de toute couverture reste « non évalué ». */
  criteria: CriterionId[];
  /** Délai propre, en millisecondes, à la place du délai par défaut de l'orchestrateur (IA : 150 s). */
  timeoutMs?: number;
  run(ctx: DetectorContext): Promise<DetectorResult>;
}
