import { describe, expect, it } from 'vitest';
import { findingSchema } from '../../../model/index.ts';
import { analyzeNavigationConsistency, analyzeNavigationSystems } from './analyze.ts';
import { onlyFinding, outcomeOf, ruleIdsOf } from './analyze-test-helpers.fixture.ts';
import {
  BREADCRUMB,
  MAIN_MENU,
  MENU_LINKS,
  SITE,
  box,
  features,
  nav,
  pageData,
} from './site-features.fixture.ts';

const FOOTER_NAV = nav('#pied', { name: 'Pied de page', region: 'footer', order: 90 });

describe('analyzeNavigationSystems : 12.1 (spec 4.2 §6)', () => {
  it('menu, recherche et plan du site : 12.1 couvert, aucun constat', () => {
    const analysis = analyzeNavigationSystems([pageData('page-1')]);
    expect(outcomeOf(analysis, 'page-1')).toEqual({
      criteria: ['12.1'],
      result: { findings: [], notApplicable: [], warnings: [] },
    });
    expect(analysis.warnings).toEqual([]);
  });

  it.each([
    ['recherche et plan du site, sans menu', features({ navBlocks: [] })],
    ['menu et recherche', features({ sitemap: null })],
    ['menu et plan du site', features({ search: null })],
    [
      'menu caché (bouton « Menu ») et recherche',
      features({ navBlocks: [nav('#m', { visible: false })], sitemap: null }),
    ],
  ])('%s : deux systèmes, aucun constat', (_, data) => {
    expect(ruleIdsOf(analyzeNavigationSystems([pageData('page-1', data)]), 'page-1')).toEqual([]);
  });

  it('menu seul : constat à vérifier 12.1.1, systèmes manquants cités', () => {
    const analysis = analyzeNavigationSystems([
      pageData('page-1', features({ search: null, sitemap: null })),
    ]);
    const finding = onlyFinding(analysis, 'page-1');
    expect(finding).toMatchObject({
      criterion: '12.1',
      test: '12.1.1',
      detector: 'site-consistency',
      ruleId: 'navigation-systems-missing',
      level: 'review',
    });
    expect(finding.message).toMatch(/menu/);
    expect(finding.message).toMatch(/moteur de recherche/);
    expect(finding.message).toMatch(/plan du site/);
    expect(finding.evidence).toContainEqual(
      expect.objectContaining({ kind: 'measure', value: 1, expected: 'au moins 2' }),
    );
    expect(findingSchema.safeParse(finding).success).toBe(true);
  });

  it('le pied de page et le fil d’Ariane ne sont pas un menu (note du glossaire)', () => {
    const data = features({ navBlocks: [FOOTER_NAV, BREADCRUMB], sitemap: null });
    expect(ruleIdsOf(analyzeNavigationSystems([pageData('page-1', data)]), 'page-1')).toEqual([
      'navigation-systems-missing',
    ]);
  });

  it('la page « plan du site » du plan compte comme plan du site', () => {
    const data = features({ search: null, sitemap: null });
    const analysis = analyzeNavigationSystems([pageData('page-1', data, { type: 'plan-du-site' })]);
    expect(ruleIdsOf(analysis, 'page-1')).toEqual([]);
  });

  it('page d’authentification : 12.1 non couvert, aucun constat', () => {
    const data = features({ navBlocks: [], search: null, sitemap: null });
    const analysis = analyzeNavigationSystems([
      pageData('page-1', data, { type: 'authentification' }),
    ]);
    expect(outcomeOf(analysis, 'page-1')).toEqual({
      criteria: [],
      result: { findings: [], notApplicable: [], warnings: [] },
    });
  });
});

describe('analyzeNavigationConsistency : 12.2 (spec 4.2 §7)', () => {
  it('pages identiques : 12.2 couvert partout, aucun constat', () => {
    const analysis = analyzeNavigationConsistency(
      ['page-1', 'page-2', 'page-3'].map((id) => pageData(id)),
    );
    for (const id of ['page-1', 'page-2', 'page-3']) {
      expect(outcomeOf(analysis, id)).toEqual({
        criteria: ['12.2'],
        result: { findings: [], notApplicable: [], warnings: [] },
      });
    }
  });

  it('page d’accueil : « non applicable » proposé, et pas de référence pour les autres', () => {
    const moved = features({
      navBlocks: [nav('#menu', { name: 'Menu principal', rect: box(0, 300, 1280, 40) })],
    });
    const analysis = analyzeNavigationConsistency([
      pageData('page-1', moved, { type: 'accueil' }),
      pageData('page-2'),
      pageData('page-3'),
    ]);
    expect(outcomeOf(analysis, 'page-1')).toEqual({
      criteria: ['12.2'],
      result: { findings: [], notApplicable: ['12.2'], warnings: [] },
    });
    expect(ruleIdsOf(analysis, 'page-2')).toEqual([]);
    expect(ruleIdsOf(analysis, 'page-3')).toEqual([]);
  });

  it('une seule page hors accueil dans l’ensemble : 12.2 non couvert', () => {
    const analysis = analyzeNavigationConsistency([
      pageData('page-1', features(), { type: 'accueil' }),
      pageData('page-2'),
    ]);
    expect(outcomeOf(analysis, 'page-2').criteria).toEqual([]);
  });

  it('menu déplacé de plus de 16 px : constat sur la page, référence citée', () => {
    const moved = features({
      navBlocks: [nav('#menu', { name: 'Menu principal', rect: box(0, 77, 1280, 40) }), BREADCRUMB],
    });
    const analysis = analyzeNavigationConsistency([
      pageData('page-1'),
      pageData('page-2', moved),
      pageData('page-3'),
    ]);
    expect(ruleIdsOf(analysis, 'page-1')).toEqual([]);
    expect(ruleIdsOf(analysis, 'page-3')).toEqual([]);
    const finding = onlyFinding(analysis, 'page-2');
    expect(finding).toMatchObject({
      criterion: '12.2',
      test: '12.2.1',
      detector: 'site-consistency',
      ruleId: 'navigation-moved',
      level: 'review',
    });
    expect(finding.message).toContain('page-1');
    expect(finding.evidence[0]).toEqual({ kind: 'element', selector: '#menu' });
    expect(finding.evidence).toContainEqual(
      expect.objectContaining({ kind: 'measure', name: 'écart vertical', value: 17, unit: 'px' }),
    );
    expect(findingSchema.safeParse(finding).success).toBe(true);
  });

  it.each([
    ['16 px vers le bas : toléré', box(0, 76, 1280, 40), []],
    ['17 px vers la droite', box(17, 60, 1280, 40), ['navigation-moved']],
    ['largeur réduite de 17 px', box(0, 60, 1263, 40), ['navigation-moved']],
    ['hauteur différente : ignorée', box(0, 60, 1280, 120), []],
  ])('%s', (_, rect, expected) => {
    const data = features({
      navBlocks: [nav('#menu', { name: 'Menu principal', rect }), BREADCRUMB],
    });
    const analysis = analyzeNavigationConsistency([pageData('page-1'), pageData('page-2', data)]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual(expected);
  });

  it('menu invisible sur une page : position non comparée', () => {
    const data = features({
      navBlocks: [
        nav('#menu', { name: 'Menu principal', rect: box(0, 0, 0, 0), visible: false }),
        BREADCRUMB,
      ],
    });
    const analysis = analyzeNavigationConsistency([pageData('page-1'), pageData('page-2', data)]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual([]);
  });

  it('ordre relatif changé dans le code source : un constat', () => {
    const data = features({
      navBlocks: [
        nav('#menu', { name: 'Menu principal', order: 30 }),
        nav('#ariane', {
          name: "Fil d'Ariane",
          order: 20,
          region: 'main',
          rect: BREADCRUMB.rect,
          links: [`${SITE}/`],
        }),
      ],
    });
    const analysis = analyzeNavigationConsistency([pageData('page-1'), pageData('page-2', data)]);
    const finding = onlyFinding(analysis, 'page-2');
    expect(finding).toMatchObject({
      ruleId: 'navigation-order-changed',
      test: '12.2.1',
      level: 'review',
    });
    expect(finding.message).toContain('page-1');
  });

  it('menu absent d’une page alors qu’il est sur la moitié au moins des pages : constat', () => {
    const analysis = analyzeNavigationConsistency([
      pageData('page-1'),
      pageData('page-2'),
      pageData('page-3', features({ navBlocks: [BREADCRUMB] })),
    ]);
    const finding = onlyFinding(analysis, 'page-3');
    expect(finding).toMatchObject({
      ruleId: 'navigation-missing',
      test: '12.2.1',
      level: 'review',
    });
    expect(finding.message).toContain('Menu principal');
  });

  it('fil d’Ariane absent d’une page : pas de constat (seuls les menus sont attendus partout)', () => {
    const analysis = analyzeNavigationConsistency([
      pageData('page-1'),
      pageData('page-2', features({ navBlocks: [MAIN_MENU] })),
    ]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual([]);
  });

  it('menus sans nom mis en correspondance par leurs liens communs', () => {
    const [a = '', b = '', c = ''] = MENU_LINKS;
    const reference = features({ navBlocks: [nav('#m1', { links: MENU_LINKS })] });
    const moved = features({
      navBlocks: [nav('#m2', { links: [a, b, c], rect: box(0, 300, 1280, 40) })],
    });
    const analysis = analyzeNavigationConsistency([
      pageData('page-1', reference),
      pageData('page-2', moved),
    ]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual(['navigation-moved']);
  });

  it('menus sans nom ni liens communs : blocs distincts, le menu de la référence manque', () => {
    const reference = features({ navBlocks: [nav('#m1', { links: MENU_LINKS })] });
    const other = features({
      navBlocks: [
        nav('#m2', { links: ['/x', '/y', '/z'].map((p) => `${SITE}${p}`), rect: box(0, 300) }),
      ],
    });
    const analysis = analyzeNavigationConsistency([
      pageData('page-1', reference),
      pageData('page-2', other),
    ]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual(['navigation-missing']);
    // Symétrique : chaque menu est sur la moitié des pages, absent de l'autre.
    expect(ruleIdsOf(analysis, 'page-1')).toEqual(['navigation-missing']);
  });

  it('fil d’Ariane mis en correspondance par son nom, liens différents', () => {
    const moved = features({
      navBlocks: [
        MAIN_MENU,
        nav('#ariane', {
          name: "Fil d'Ariane",
          order: 20,
          region: 'main',
          rect: box(20, 400, 600, 20),
          links: [`${SITE}/`, `${SITE}/services`],
        }),
      ],
    });
    const analysis = analyzeNavigationConsistency([pageData('page-1'), pageData('page-2', moved)]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual(['navigation-moved']);
  });

  it('fils d’Ariane de noms différents : jamais mis en correspondance, même avec les mêmes liens', () => {
    const other = features({
      navBlocks: [
        MAIN_MENU,
        nav('#ariane', {
          name: 'Vous êtes ici',
          order: 20,
          region: 'main',
          rect: box(20, 400, 600, 20),
          links: [`${SITE}/`],
        }),
      ],
    });
    const analysis = analyzeNavigationConsistency([pageData('page-1'), pageData('page-2', other)]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual([]);
  });

  it('deux blocs d’évitement sur une page : seul le premier est comparé à la référence', () => {
    const skip = (selector: string, order: number, y: number) =>
      nav(selector, {
        fragment: true,
        order,
        region: 'none',
        rect: box(0, y, 200, 20),
        links: [`${SITE}/`],
      });
    const reference = features({ navBlocks: [skip('#evitement', 1, 0), MAIN_MENU] });
    const doubled = features({
      navBlocks: [skip('#evitement', 1, 0), MAIN_MENU, skip('#retour', 50, 900)],
    });
    const analysis = analyzeNavigationConsistency([
      pageData('page-1', reference),
      pageData('page-2', doubled),
    ]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual([]);
  });

  it('ensembles distincts : jamais comparés', () => {
    const moved = features({
      navBlocks: [nav('#menu', { name: 'Menu principal', rect: box(0, 300) })],
    });
    const analysis = analyzeNavigationConsistency([
      pageData('page-1'),
      pageData('page-2'),
      pageData('page-3', moved, { group: 'blog' }),
    ]);
    expect(ruleIdsOf(analysis, 'page-3')).toEqual([]);
    expect(outcomeOf(analysis, 'page-3').criteria).toEqual([]);
    expect(outcomeOf(analysis, 'page-2').criteria).toEqual(['12.2']);
  });
});
