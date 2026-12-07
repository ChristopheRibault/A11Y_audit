import { describe, expect, it } from 'vitest';
import { proposedStatusSchema } from './index.ts';

describe('proposedStatusSchema', () => {
  it('accepte exactement les cinq statuts proposés de l’architecture', () => {
    expect(proposedStatusSchema.options).toEqual([
      'non_conforme',
      'a_verifier',
      'aucun_probleme_detecte',
      'non_applicable',
      'non_evalue',
    ]);
  });

  it.each(['conforme', 'C', 'NC', 'NA'])(
    'refuse %j (jamais « conforme » ni statut final)',
    (status) => {
      expect(proposedStatusSchema.safeParse(status).success).toBe(false);
    },
  );
});
