import type { NodeResult, Result } from 'axe-core';
import { describe, expect, it } from 'vitest';
import { MAX_EXCERPT_LENGTH, findingSchema, type Finding } from '../../../model/index.ts';
import framesJson from './__fixtures__/frames.json' with { type: 'json' };
import imagesJson from './__fixtures__/images.json' with { type: 'json' };
import mediaJson from './__fixtures__/media.json' with { type: 'json' };
import structureJson from './__fixtures__/structure.json' with { type: 'json' };
import { axeResultsToDetectorResult, type AxeRawResults } from './convert.ts';
import type { AxeRuleMapping } from './mapping.ts';

// Résultats réels d'axe-core 4.14.1 (traduction française) sur les fixtures `fixtures/pages/axe/`,
// réduits aux champs utiles (détail des vérifications `any`/`all`/`none` vidé).
const images = imagesJson as AxeRawResults;
const frames = framesJson as AxeRawResults;
const structure = structureJson as AxeRawResults;
const media = mediaJson as AxeRawResults;

const VERSION = '4.14.1';

/** Table réduite, pour des tests indépendants de la table réelle. */
const mapping: AxeRuleMapping = {
  'image-alt': [{ criterion: '1.1', test: '1.1.1' }],
  'input-image-alt': [{ criterion: '1.1', test: '1.1.3' }],
  'role-img-alt': [{ criterion: '1.1', test: '1.1.1' }],
  'svg-img-alt': [{ criterion: '1.1', test: '1.1.5' }],
  'area-alt': [{ criterion: '1.1', test: '1.1.2' }],
  'object-alt': [{ criterion: '1.1', test: '1.1.6' }],
  'frame-title': [{ criterion: '2.1', test: '2.1.1' }],
  'heading-order': [{ criterion: '9.1' }],
  region: [{ criterion: '9.2', test: '9.2.1' }],
  'video-caption': [{ criterion: '4.3', test: '4.3.1' }],
};

function convert(
  results: AxeRawResults,
  options: Partial<Parameters<typeof axeResultsToDetectorResult>[1]> = {},
) {
  return axeResultsToDetectorResult(results, {
    mapping,
    maxNodesPerRule: 10,
    expectedVersion: VERSION,
    incompleteAsWarning: {},
    ...options,
  });
}

function only<T>(list: readonly T[]): T {
  expect(list).toHaveLength(1);
  return list[0] as T;
}

function byRule(findings: readonly Finding[], ruleId: string): Finding[] {
  return findings.filter((finding) => finding.ruleId === ruleId);
}

const baseNode: NodeResult = {
  any: [],
  all: [],
  none: [],
  impact: 'serious',
  html: '<p class="x">x</p>',
  target: ['.x'],
  failureSummary: 'Corriger le problème suivant : \n  exemple',
};

function rule(id: string, overrides: Partial<Result> = {}): Result {
  return {
    id,
    impact: 'serious',
    tags: ['wcag2a'],
    description: `Description de ${id}`,
    help: `Aide de ${id}`,
    helpUrl: `https://dequeuniversity.com/rules/axe/4.14/${id}?application=playwright&lang=fr`,
    nodes: [baseNode],
    ...overrides,
  };
}

function results(violations: Result[], incomplete: Result[] = []): AxeRawResults {
  return { testEngine: { name: 'axe-core', version: VERSION }, violations, incomplete };
}

describe('axeResultsToDetectorResult : niveaux', () => {
  it('une violation d’une règle WCAG donne un constat certain', () => {
    const finding = only(byRule(convert(images).findings, 'image-alt'));
    expect(finding.level).toBe('certain');
  });

  it('un résultat incomplete donne un constat review', () => {
    const finding = only(convert(media).findings);
    expect(finding).toMatchObject({ ruleId: 'video-caption', level: 'review' });
  });

  it('une violation d’une règle best-practice donne un constat review', () => {
    const { findings } = convert(structure);
    expect(only(byRule(findings, 'heading-order')).level).toBe('review');
    expect(byRule(findings, 'region').map((finding) => finding.level)).toEqual(
      Array(4).fill('review'),
    );
  });

  it('une violation d’une règle experimental donne un constat review', () => {
    const raw = results([rule('p-as-heading', { tags: ['wcag2a', 'experimental'] })]);
    expect(only(convert(raw).findings).level).toBe('review');
  });
});

describe('axeResultsToDetectorResult : contenu du constat', () => {
  it('reprend critère, test, règle, message, recommandation, lien et preuve', () => {
    const imageAlt = images.violations.find((r) => r.id === 'image-alt');
    const node = imageAlt?.nodes[0];
    const finding = only(byRule(convert(images).findings, 'image-alt'));
    expect(finding).toEqual({
      criterion: '1.1',
      test: '1.1.1',
      detector: 'axe',
      ruleId: 'image-alt',
      level: 'certain',
      message: 'Les images doivent avoir une alternative textuelle',
      recommendation: node?.failureSummary,
      helpUrl: imageAlt?.helpUrl,
      evidence: [{ kind: 'element', selector: '#img-sans-alt', html: node?.html }],
    });
  });

  it('une règle rattachée sans test ne porte pas de test', () => {
    const finding = only(byRule(convert(structure).findings, 'heading-order'));
    expect(finding.criterion).toBe('9.1');
    expect(finding).not.toHaveProperty('test');
  });

  it('une règle absente de la table donne le critère « ? », sans test', () => {
    const { findings } = convert(structure);
    const unmapped = byRule(findings, 'tabindex');
    expect(unmapped).toHaveLength(1);
    expect(unmapped[0]).toMatchObject({ criterion: '?', level: 'review' });
    expect(unmapped[0]).not.toHaveProperty('test');
  });

  it('une règle rattachée à deux critères donne un constat par critère, avec la même preuve', () => {
    const twoCriteria: AxeRuleMapping = {
      region: [{ criterion: '9.2', test: '9.2.1' }, { criterion: '12.6' }],
    };
    const { findings } = convert(structure, { mapping: twoCriteria });
    const region = byRule(findings, 'region');
    expect(region).toHaveLength(8);
    expect(region.map((finding) => finding.criterion)).toEqual([
      '9.2',
      '12.6',
      '9.2',
      '12.6',
      '9.2',
      '12.6',
      '9.2',
      '12.6',
    ]);
    expect(region[0]?.evidence).toEqual(region[1]?.evidence);
    expect(region[1]).not.toHaveProperty('test');
  });

  it('sans failureSummary, pas de recommandation', () => {
    const node: NodeResult = { any: [], all: [], none: [], html: baseNode.html, target: ['.x'] };
    const finding = only(convert(results([rule('image-alt', { nodes: [node] })])).findings);
    expect(finding).not.toHaveProperty('recommendation');
  });

  it('une règle sans élément ne produit pas de constat', () => {
    expect(convert(results([rule('image-alt', { nodes: [] })])).findings).toEqual([]);
  });
});

describe('axeResultsToDetectorResult : preuve', () => {
  it('un élément dans une iframe : niveaux de sélecteur joints par « >> »', () => {
    const finding = only(byRule(convert(frames).findings, 'image-alt'));
    expect(finding.evidence).toEqual([
      expect.objectContaining({ selector: '#cadre-sans-titre >> #img-dans-cadre' }),
    ]);
  });

  it('un élément dans une racine fantôme : niveaux aplatis et joints par « >> »', () => {
    const node: NodeResult = { ...baseNode, target: ['#hote', ['#hote', '.dedans']] };
    const finding = only(convert(results([rule('image-alt', { nodes: [node] })])).findings);
    expect(finding.evidence[0]).toMatchObject({ selector: '#hote >> #hote >> .dedans' });
  });

  it(`un extrait HTML trop long est tronqué à ${MAX_EXCERPT_LENGTH} caractères, « … » compris`, () => {
    const html = `<p>${'a'.repeat(5000)}</p>`;
    const finding = only(
      convert(results([rule('image-alt', { nodes: [{ ...baseNode, html }] })])).findings,
    );
    const evidence = finding.evidence[0];
    expect(evidence?.kind).toBe('element');
    const excerpt = evidence?.kind === 'element' ? (evidence.html ?? '') : '';
    expect(excerpt).toHaveLength(MAX_EXCERPT_LENGTH);
    expect(excerpt.endsWith('…')).toBe(true);
    expect(excerpt.startsWith(html.slice(0, MAX_EXCERPT_LENGTH - 1))).toBe(true);
  });

  it('un extrait HTML court est repris tel quel', () => {
    const finding = only(convert(results([rule('image-alt')])).findings);
    expect(finding.evidence[0]).toMatchObject({ html: baseNode.html });
  });
});

describe('axeResultsToDetectorResult : plafond par règle', () => {
  const nodes = Array.from({ length: 23 }, (_, i) => ({ ...baseNode, target: [`#n${i}`] }));

  it('au-delà du plafond : les premiers éléments, et le total dans le message', () => {
    const { findings } = convert(results([rule('image-alt', { nodes })]));
    expect(findings).toHaveLength(10);
    expect(findings.map((finding) => finding.evidence[0])).toEqual(
      nodes
        .slice(0, 10)
        .map((node): unknown => expect.objectContaining({ selector: node.target[0] })),
    );
    for (const finding of findings) {
      expect(finding.message).toBe('Aide de image-alt (23 éléments concernés, 10 relevés)');
    }
  });

  it('au plafond exactement : pas de mention', () => {
    const { findings } = convert(results([rule('image-alt', { nodes: nodes.slice(0, 10) })]));
    expect(findings).toHaveLength(10);
    expect(findings[0]?.message).toBe('Aide de image-alt');
  });

  it('le plafond est un paramètre', () => {
    const { findings } = convert(results([rule('image-alt', { nodes })]), { maxNodesPerRule: 3 });
    expect(findings).toHaveLength(3);
    expect(findings[0]?.message).toBe('Aide de image-alt (23 éléments concernés, 3 relevés)');
  });

  it('le plafond s’applique séparément aux violations et aux incomplete', () => {
    const raw = results([rule('image-alt', { nodes })], [rule('image-alt', { nodes })]);
    const { findings } = convert(raw);
    expect(findings.filter((finding) => finding.level === 'certain')).toHaveLength(10);
    expect(findings.filter((finding) => finding.level === 'review')).toHaveLength(10);
  });
});

describe('axeResultsToDetectorResult : ensemble du résultat', () => {
  it('ordre : violations puis incomplete, dans l’ordre d’axe', () => {
    const { findings } = convert(frames);
    expect(findings.map((finding) => [finding.ruleId, finding.level])).toEqual([
      ['frame-title', 'certain'],
      ['image-alt', 'certain'],
      ['bypass', 'review'],
    ]);
  });

  it('les règles de la page images donnent six constats certains, critère 1.1', () => {
    const { findings } = convert(images);
    expect(findings.map((finding) => finding.ruleId)).toEqual(images.violations.map((r) => r.id));
    expect(new Set(findings.map((finding) => `${finding.criterion}/${finding.level}`))).toEqual(
      new Set(['1.1/certain']),
    );
  });

  it('résultats vides : aucun constat, aucun avertissement, notApplicable vide', () => {
    expect(convert(results([]))).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });

  it('même entrée, même sortie', () => {
    expect(convert(structure)).toEqual(convert(structure));
  });

  it('notApplicable reste vide en 1.3', () => {
    expect(convert(images).notApplicable).toEqual([]);
  });

  it('version d’axe exécutée inattendue : avertissement', () => {
    const raw = { ...results([]), testEngine: { name: 'axe-core', version: '4.13.0' } };
    const warning = only(convert(raw).warnings);
    expect(warning).toContain('4.13.0');
    expect(warning).toContain(VERSION);
  });

  it('tout constat produit est valide pour findingSchema', () => {
    const all = [images, frames, structure, media].flatMap((raw) => convert(raw).findings);
    expect(all.length).toBeGreaterThan(0);
    for (const finding of all) {
      expect(findingSchema.parse(finding)).toEqual(finding);
    }
  });
});

describe('axeResultsToDetectorResult : incomplete traités en avertissements', () => {
  const asWarning = { 'frame-tested': 'Contenu d’un cadre non analysé par axe' };
  const frameNode = (selector: string): NodeResult => ({ ...baseNode, target: [selector] });

  it('un incomplete d’une telle règle donne un avertissement par règle, sans constat', () => {
    const raw = results(
      [],
      [rule('frame-tested', { nodes: [frameNode('#cadre-a'), frameNode('#cadre-b')] })],
    );
    const { findings, warnings } = convert(raw, { incompleteAsWarning: asWarning });
    expect(findings).toEqual([]);
    expect(warnings).toEqual(['Contenu d’un cadre non analysé par axe : #cadre-a, #cadre-b']);
  });

  it('les niveaux de sélecteur d’un élément restent joints par « >> »', () => {
    const raw = results(
      [],
      [rule('frame-tested', { nodes: [{ ...baseNode, target: [['#hote', '#cadre']] }] })],
    );
    const { warnings } = convert(raw, { incompleteAsWarning: asWarning });
    expect(warnings).toEqual(['Contenu d’un cadre non analysé par axe : #hote >> #cadre']);
  });

  it('les autres incomplete restent des constats', () => {
    const raw = results([], [rule('frame-tested'), rule('frame-title')]);
    const { findings, warnings } = convert(raw, { incompleteAsWarning: asWarning });
    expect(findings.map((f) => [f.ruleId, f.level])).toEqual([['frame-title', 'review']]);
    expect(warnings).toHaveLength(1);
  });

  it('une violation d’une telle règle reste un constat', () => {
    const custom: AxeRuleMapping = { ...mapping, 'frame-title': [{ criterion: '2.1' }] };
    const raw = results([rule('frame-title')], [rule('frame-title')]);
    const { findings, warnings } = convert(raw, {
      mapping: custom,
      incompleteAsWarning: { 'frame-title': 'Non déterminé' },
    });
    expect(findings.map((f) => [f.ruleId, f.level])).toEqual([['frame-title', 'certain']]);
    expect(warnings).toEqual(['Non déterminé : .x']);
  });

  it('sans élément, pas d’avertissement', () => {
    const raw = results([], [rule('frame-tested', { nodes: [] })]);
    expect(convert(raw, { incompleteAsWarning: asWarning }).warnings).toEqual([]);
  });
});

describe('axeResultsToDetectorResult : cibles indicatives', () => {
  it('une cible indicative produit un constat comme les autres', () => {
    const custom: AxeRuleMapping = {
      'image-redundant-alt': [{ criterion: '1.3', test: '1.3.1', indicative: true }],
    };
    const { findings } = convert(results([], [rule('image-redundant-alt')]), { mapping: custom });
    expect(only(findings)).toMatchObject({
      criterion: '1.3',
      test: '1.3.1',
      ruleId: 'image-redundant-alt',
      level: 'review',
    });
  });
});
