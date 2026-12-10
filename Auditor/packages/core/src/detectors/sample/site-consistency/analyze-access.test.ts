import { describe, expect, it } from 'vitest';
import { findingSchema } from '../../../model/index.ts';
import { analyzeAccessConsistency } from './analyze.ts';
import { onlyFinding, outcomeOf, ruleIdsOf } from './analyze-test-helpers.fixture.ts';
import { SEARCH, SITEMAP, access, box, features, pageData } from './site-features.fixture.ts';

const COVERED = ['12.4', '12.5'];

describe('analyzeAccessConsistency : 12.4 et 12.5 (spec 4.2 §8)', () => {
  it('accès identiques, page d’accueil comprise : 12.4 et 12.5 couverts, aucun constat', () => {
    const analysis = analyzeAccessConsistency([
      pageData('page-1', features(), { type: 'accueil' }),
      pageData('page-2'),
      pageData('page-3'),
    ]);
    for (const id of ['page-1', 'page-2', 'page-3']) {
      expect(outcomeOf(analysis, id)).toEqual({
        criteria: COVERED,
        result: { findings: [], notApplicable: [], warnings: [] },
      });
    }
    expect(analysis.warnings).toEqual([]);
  });

  it('plan du site absent d’une page : 12.4.1 sitemap-access-missing, référence citée', () => {
    const analysis = analyzeAccessConsistency([
      pageData('page-1'),
      pageData('page-2'),
      pageData('page-3', features({ sitemap: null })),
    ]);
    const finding = onlyFinding(analysis, 'page-3');
    expect(finding).toMatchObject({
      criterion: '12.4',
      test: '12.4.1',
      detector: 'site-consistency',
      ruleId: 'sitemap-access-missing',
      level: 'review',
    });
    expect(finding.message).toContain('page-1');
    expect(findingSchema.safeParse(finding).success).toBe(true);
  });

  it('référence : la première page qui a l’accès', () => {
    const analysis = analyzeAccessConsistency([
      pageData('page-1', features({ sitemap: null })),
      pageData('page-2'),
      pageData('page-3'),
    ]);
    expect(ruleIdsOf(analysis, 'page-1')).toEqual(['sitemap-access-missing']);
    expect(onlyFinding(analysis, 'page-1').message).toContain('page-2');
    expect(ruleIdsOf(analysis, 'page-3')).toEqual([]);
  });

  it('recherche par un bouton au lieu d’un champ : 12.5.1 search-access-different', () => {
    const button = access('#ouvrir', 'button', { name: 'Rechercher', order: 5 });
    const analysis = analyzeAccessConsistency([
      pageData('page-1'),
      pageData('page-2', features({ search: button })),
    ]);
    const finding = onlyFinding(analysis, 'page-2');
    expect(finding).toMatchObject({
      criterion: '12.5',
      test: '12.5.1',
      ruleId: 'search-access-different',
      level: 'review',
    });
    expect(finding.evidence[0]).toEqual({ kind: 'element', selector: '#ouvrir' });
  });

  it('région différente : 12.4.2 sitemap-access-moved', () => {
    const footer = { ...SITEMAP, region: 'footer' as const };
    const analysis = analyzeAccessConsistency([
      pageData('page-1'),
      pageData('page-2', features({ sitemap: footer })),
    ]);
    expect(onlyFinding(analysis, 'page-2')).toMatchObject({
      criterion: '12.4',
      test: '12.4.2',
      ruleId: 'sitemap-access-moved',
    });
  });

  it.each([
    [
      'en-tête, 17 px vers la gauche',
      'header',
      box(1017, 10, 200, 30),
      box(1000, 10, 200, 30),
      ['search-access-moved'],
    ],
    [
      'en-tête, 17 px vers le bas',
      'header',
      box(1000, 27, 200, 30),
      box(1000, 10, 200, 30),
      ['search-access-moved'],
    ],
    ['en-tête, 16 px : toléré', 'header', box(1016, 26, 200, 30), box(1000, 10, 200, 30), []],
    [
      'pied de page, 300 px plus bas : hauteur ignorée',
      'footer',
      box(1000, 2300, 200, 30),
      box(1000, 2000, 200, 30),
      [],
    ],
    [
      'pied de page, 40 px vers la droite',
      'footer',
      box(1040, 2000, 200, 30),
      box(1000, 2000, 200, 30),
      ['search-access-moved'],
    ],
  ] as const)('%s', (_, region, rect, referenceRect, expected) => {
    const reference = { ...SEARCH, region, rect: referenceRect };
    const other = { ...SEARCH, region, rect };
    const analysis = analyzeAccessConsistency([
      pageData('page-1', features({ search: reference })),
      pageData('page-2', features({ search: other })),
    ]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual(expected);
  });

  it('accès invisible : région comparée, position non', () => {
    const hidden = { ...SEARCH, rect: box(0, 0, 0, 0), visible: false };
    const analysis = analyzeAccessConsistency([
      pageData('page-1'),
      pageData('page-2', features({ search: hidden })),
    ]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual([]);
  });

  it('ordre relatif aux menus changé : 12.4.3 sitemap-access-order', () => {
    // Référence : lien avant le menu (rang 3 < 10) ; ici après le menu et le fil d'Ariane.
    const after = { ...SITEMAP, order: 50 };
    const analysis = analyzeAccessConsistency([
      pageData('page-1'),
      pageData('page-2', features({ sitemap: after })),
    ]);
    expect(onlyFinding(analysis, 'page-2')).toMatchObject({
      criterion: '12.4',
      test: '12.4.3',
      ruleId: 'sitemap-access-order',
    });
  });

  it('ordre relatif de la recherche : 12.5.3 search-access-order', () => {
    const after = { ...SEARCH, order: 15 };
    const analysis = analyzeAccessConsistency([
      pageData('page-1'),
      pageData('page-2', features({ search: after })),
    ]);
    expect(onlyFinding(analysis, 'page-2')).toMatchObject({
      test: '12.5.3',
      ruleId: 'search-access-order',
    });
  });

  it('aucun plan du site repéré dans l’ensemble : 12.4 non couvert, avertissement ; 12.5 couvert', () => {
    const data = features({ sitemap: null });
    const analysis = analyzeAccessConsistency([pageData('page-1', data), pageData('page-2', data)]);
    expect(outcomeOf(analysis, 'page-1').criteria).toEqual(['12.5']);
    expect(outcomeOf(analysis, 'page-2').criteria).toEqual(['12.5']);
    expect(analysis.warnings).toEqual([
      'Aucun accès au plan du site repéré dans l’ensemble « site ».',
    ]);
  });

  it('aucun moteur de recherche repéré : 12.5 non couvert, avertissement', () => {
    const data = features({ search: null });
    const analysis = analyzeAccessConsistency([pageData('page-1', data), pageData('page-2', data)]);
    expect(outcomeOf(analysis, 'page-1').criteria).toEqual(['12.4']);
    expect(analysis.warnings).toEqual([
      'Aucun accès au moteur de recherche repéré dans l’ensemble « site ».',
    ]);
  });

  it('ensemble d’une seule page : 12.4 et 12.5 non couverts', () => {
    const analysis = analyzeAccessConsistency([
      pageData('page-1'),
      pageData('page-2'),
      pageData('page-3', features({ sitemap: null }), { group: 'blog' }),
    ]);
    expect(outcomeOf(analysis, 'page-3').criteria).toEqual([]);
    expect(ruleIdsOf(analysis, 'page-3')).toEqual([]);
    expect(outcomeOf(analysis, 'page-2').criteria).toEqual(COVERED);
  });
});
