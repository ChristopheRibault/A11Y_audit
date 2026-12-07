import { z } from 'zod';

/** Longueur maximale d'un extrait (code HTML, texte relevé) : le producteur tronque, le schéma refuse au-delà. */
export const MAX_EXCERPT_LENGTH = 1000;

/** Critère RGAA (`1.1`, `10.11`) ou `?` pour une règle pas encore rattachée. Seul le format est contrôlé ici. */
export const criterionIdSchema = z.string().regex(/^(\d{1,2}\.\d{1,2}|\?)$/);
export type CriterionId = z.infer<typeof criterionIdSchema>;

/** Test RGAA (`1.1.1`). */
export const testIdSchema = z.string().regex(/^\d{1,2}\.\d{1,2}\.\d{1,2}$/);
export type TestId = z.infer<typeof testIdSchema>;

/** certain = fait mesuré par un détecteur déterministe ; ai = proposition d'un modèle ; review = vérification humaine demandée. */
export const levelSchema = z.enum(['certain', 'ai', 'review']);
export type Level = z.infer<typeof levelSchema>;

const nonEmpty = z.string().min(1);
const excerpt = nonEmpty.max(MAX_EXCERPT_LENGTH);

export const evidenceSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('element'),
    selector: nonEmpty,
    html: excerpt.optional(),
  }),
  z.strictObject({
    kind: z.literal('excerpt'),
    label: nonEmpty.optional(),
    value: excerpt,
  }),
  z.strictObject({
    kind: z.literal('measure'),
    name: nonEmpty,
    value: z.number(),
    unit: nonEmpty.optional(),
    expected: nonEmpty.optional(),
  }),
  z.strictObject({
    kind: z.literal('screenshot'),
    ref: nonEmpty,
  }),
]);
export type Evidence = z.infer<typeof evidenceSchema>;

/** Preuves qui localisent ou mesurent : une capture seule ne suffit pas (règle de gestion n° 5). */
const locatesOrMeasures = (evidence: Evidence): boolean => evidence.kind !== 'screenshot';

export const findingSchema = z.strictObject({
  criterion: criterionIdSchema,
  test: testIdSchema.optional(),
  detector: nonEmpty,
  ruleId: nonEmpty,
  level: levelSchema,
  message: nonEmpty,
  recommendation: nonEmpty.optional(),
  helpUrl: z.url({ protocol: /^https?$/ }).optional(),
  evidence: z
    .array(evidenceSchema)
    .min(1)
    .refine((list) => list.some(locatesOrMeasures), {
      message: 'Au moins une preuve doit localiser (élément, extrait) ou mesurer.',
    }),
});
export type Finding = z.infer<typeof findingSchema>;
