import { describe, expect, it } from 'vitest';
import invalidCases from './__fixtures__/invalid.json' with { type: 'json' };
import miniValid from './__fixtures__/mini.valid.json' with { type: 'json' };
import { buildReferential, RgaaFormatError } from './index.ts';

describe('buildReferential : fichier au format officiel valide', () => {
  const referential = buildReferential(miniValid, '4.1.2');

  it('conserve la version demandée', () => {
    expect(referential.version).toBe('4.1.2');
  });

  it('produit les thématiques dans l’ordre', () => {
    expect(referential.themes).toEqual([
      { number: 1, title: 'Images' },
      { number: 2, title: 'Cadres' },
    ]);
  });

  it('transforme un critère complet sans altérer les textes officiels', () => {
    const criterion = referential.get('1.1');
    expect(criterion).toEqual({
      id: '1.1',
      theme: 1,
      number: 1,
      title: 'Chaque [image](#image) a-t-elle une alternative ?',
      tests: [
        { id: '1.1.1', text: ['Test un ?'] },
        {
          id: '1.1.2',
          text: ['Test deux, vérifie-t-il ces conditions ?', 'Condition A ;', 'Condition B.'],
        },
        { id: '1.1.3', text: ['Test trois ?'] },
        { id: '1.1.4', text: ['Test quatre ?'] },
        { id: '1.1.5', text: ['Test cinq ?'] },
        { id: '1.1.6', text: ['Test six ?'] },
        { id: '1.1.7', text: ['Test sept ?'] },
        { id: '1.1.8', text: ['Test huit ?'] },
        { id: '1.1.9', text: ['Test neuf ?'] },
        { id: '1.1.10', text: ['Test dix ?'] },
      ],
      wcag: ['1.1.1 Non-text Content (A)'],
      techniques: ['H36', 'H37'],
      technicalNotes: ['Une note technique.'],
      particularCases: ['Un cas particulier :', '- Point A ;', '- Point B.'],
    });
  });

  it('met à plat les listes à puces des notes et cas particuliers (éléments repris mot pour mot)', () => {
    expect(referential.get('1.1').particularCases).toEqual([
      'Un cas particulier :',
      '- Point A ;',
      '- Point B.',
    ]);
  });

  it('donne des listes vides quand références, notes et cas particuliers sont absents', () => {
    const criterion = referential.get('1.2');
    expect(criterion.wcag).toEqual([]);
    expect(criterion.techniques).toEqual([]);
    expect(criterion.technicalNotes).toEqual([]);
    expect(criterion.particularCases).toEqual([]);
  });

  it('accepte un objet de références vide (cas de 13.12 dans le fichier officiel)', () => {
    const criterion = referential.get('2.1');
    expect(criterion.wcag).toEqual(['4.1.2 Name, Role, Value (A)']);
    expect(criterion.techniques).toEqual([]);
  });

  it('liste les critères dans l’ordre du référentiel', () => {
    expect(referential.criteria.map((c) => c.id)).toEqual(['1.1', '1.2', '2.1']);
  });
});

describe('buildReferential : fichier invalide', () => {
  it.each(invalidCases)('refuse : $case', ({ raw, error }) => {
    expect(() => buildReferential(raw, '4.1.2')).toThrow(RgaaFormatError);
    expect(() => buildReferential(raw, '4.1.2')).toThrow(error);
  });

  it('refuse une valeur qui n’est pas un objet', () => {
    expect(() => buildReferential(null, '4.1.2')).toThrow(RgaaFormatError);
    expect(() => buildReferential([], '4.1.2')).toThrow(RgaaFormatError);
  });
});
