import { describe, expect, it } from 'vitest';
import { PROPOSED_STATUSES, PROPOSED_STATUS_LABELS } from './labels.ts';

describe('libellés des statuts proposés (spec 5.1, §6.3)', () => {
  it('ordre d’affichage : du plus grave au moins informatif', () => {
    expect(PROPOSED_STATUSES).toEqual([
      'non_conforme',
      'a_verifier',
      'aucun_probleme_detecte',
      'non_applicable',
      'non_evalue',
    ]);
  });

  it('singulier et pluriel', () => {
    expect(PROPOSED_STATUS_LABELS).toEqual({
      non_conforme: { one: 'Non conforme', many: 'Non conformes' },
      a_verifier: { one: 'À vérifier', many: 'À vérifier' },
      aucun_probleme_detecte: { one: 'Aucun problème détecté', many: 'Aucun problème détecté' },
      non_applicable: { one: 'Non applicable', many: 'Non applicables' },
      non_evalue: { one: 'Non évalué', many: 'Non évalués' },
    });
  });
});
