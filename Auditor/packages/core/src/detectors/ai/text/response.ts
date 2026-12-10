import { z } from 'zod';

/**
 * Réponse attendue du modèle. Pas de contrainte de longueur (la sortie structurée des fournisseurs
 * ne les prend pas toutes en charge) : le détecteur coupe raison et proposition.
 */
export const JUDGE_RESPONSE_SCHEMA = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      verdict: z.enum(['pertinent', 'non_pertinent', 'incertain']),
      reason: z.string(),
      suggestion: z.string().nullable(),
    }),
  ),
});

export type JudgeResponse = z.infer<typeof JUDGE_RESPONSE_SCHEMA>;
export type JudgeItem = JudgeResponse['items'][number];
export type JudgeVerdict = JudgeItem['verdict'];
