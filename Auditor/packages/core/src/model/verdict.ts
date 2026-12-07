import { z } from 'zod';

/** Verdict proposé par l'agrégateur pour un critère sur une page. Jamais « conforme » : seul un humain conclut. */
export const proposedStatusSchema = z.enum([
  'non_conforme',
  'a_verifier',
  'aucun_probleme_detecte',
  'non_applicable',
  'non_evalue',
]);
export type ProposedStatus = z.infer<typeof proposedStatusSchema>;
