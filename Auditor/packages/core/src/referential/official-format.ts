import { z } from 'zod';

/**
 * Structure du fichier officiel `RGAA/criteres.json` (dépôt DISIC/accessibilite.numerique.gouv.fr).
 * Stricte : un champ inattendu signale un changement de format lors d'une mise à jour du fichier.
 */
const text = z.string().min(1);
const textList = z.array(z.string());

/** Notes et cas particuliers : paragraphes, ou liste à puces `{ ul: [...] }` dont chaque élément commence par `- `. */
const textBlocks = z.array(
  z.union([z.string(), z.strictObject({ ul: textList })], {
    error: (issue) =>
      `bloc inattendu (texte ou { ul: [...] } attendu) : ${JSON.stringify(issue.input)}`,
  }),
);

const officialReferenceSchema = z.strictObject({
  wcag: textList.optional(),
  techniques: textList.optional(),
});

const officialCriterionSchema = z.strictObject({
  criterium: z.strictObject({
    number: z.int().positive(),
    title: text,
    tests: z.record(z.string().regex(/^\d+$/), textList),
    references: z.array(officialReferenceSchema).optional(),
    technicalNote: textBlocks.optional(),
    particularCases: textBlocks.optional(),
  }),
});

export const officialFileSchema = z.strictObject({
  wcag: z.strictObject({ version: z.number() }),
  topics: z.array(
    z.strictObject({
      topic: text,
      number: z.int().positive(),
      criteria: z.array(officialCriterionSchema),
    }),
  ),
});

export type OfficialFile = z.infer<typeof officialFileSchema>;
