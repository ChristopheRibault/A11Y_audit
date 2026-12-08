import { describe, expect, it } from 'vitest';
import { detectorResultSchema, type DetectorResult } from '../../../model/index.ts';
import type { FocusTarget } from '../focus-tool.ts';
import { analyzeTextFit, type TextFitAnalysisOptions } from './analyze.ts';
import type { TextFitProbe, TextOverflow } from './probe.ts';

function target(uid: number, id: string, name: string, tag = 'div'): FocusTarget {
  return { uid, selector: `#${id}`, tag, name, html: `<${tag} id="${id}">${name}</${tag}>` };
}

const BOX = target(0, 'boite', 'Un texte de deux lignes');
const BUTTON = target(1, 'envoyer', 'Envoyer', 'button');

function overflow(
  element: FocusTarget,
  axis: TextOverflow['axis'],
  mode: TextOverflow['mode'],
  excess: number,
): TextOverflow {
  return { element, axis, mode, excess };
}

function probe(overflows: TextOverflow[], overflowsTotal = overflows.length): TextFitProbe {
  return { overflows, overflowsTotal };
}

function analyze(input: TextFitProbe, options: TextFitAnalysisOptions): DetectorResult {
  const result = analyzeTextFit(input, options);
  expect(detectorResultSchema.parse(result)).toEqual(result);
  return result;
}

const elementOf = (t: FocusTarget) => ({ kind: 'element', selector: t.selector, html: t.html });
const measure = (value: number) => ({
  kind: 'measure',
  name: 'excédent',
  value,
  unit: 'px',
  expected: '≤ 1',
});

describe('analyzeTextFit : sans débordement', () => {
  it.each(['zoom', 'spacing'] as const)('%s : aucun constat, aucun avertissement', (kind) => {
    expect(analyze(probe([]), { kind })).toEqual({
      findings: [],
      notApplicable: [],
      warnings: [],
    });
  });
});

describe('analyzeTextFit : zoom (10.4.1, review)', () => {
  const zoom = { criterion: '10.4', test: '10.4.1', detector: 'text-zoom', level: 'review' };

  it('texte coupé : text-zoom-clipped, preuves = élément, excédent', () => {
    expect(
      analyze(probe([overflow(BOX, 'vertical', 'clip', 32)]), { kind: 'zoom' }).findings,
    ).toEqual([
      {
        ...zoom,
        ruleId: 'text-zoom-clipped',
        message:
          'À 200 % (fenêtre de 640 px), le texte de <div> « Un texte de deux lignes » est coupé : 32 px masqués en hauteur (overflow: hidden).',
        evidence: [elementOf(BOX), measure(32)],
      },
    ]);
  });

  it('texte qui déborde : text-zoom-overflow, risque de chevauchement', () => {
    const [finding] = analyze(probe([overflow(BOX, 'vertical', 'visible', 32)]), {
      kind: 'zoom',
    }).findings;
    expect([finding?.ruleId, finding?.message]).toEqual([
      'text-zoom-overflow',
      'À 200 % (fenêtre de 640 px), le texte de <div> « Un texte de deux lignes » déborde de sa boîte de 32 px en hauteur : risque de chevauchement.',
    ]);
  });
});

describe('analyzeTextFit : espacement (10.12.1, review)', () => {
  const spacing = {
    criterion: '10.12',
    test: '10.12.1',
    detector: 'text-spacing',
    level: 'review',
  };

  it('texte coupé en largeur : text-spacing-clipped, capture citée en dernier', () => {
    expect(
      analyze(probe([overflow(BUTTON, 'horizontal', 'clip', 11)]), {
        kind: 'spacing',
        screenshotRef: 'espacement.png',
      }).findings,
    ).toEqual([
      {
        ...spacing,
        ruleId: 'text-spacing-clipped',
        message:
          'Avec les espacements de texte agrandis, le texte de <button> « Envoyer » est coupé : 11 px masqués en largeur (overflow: hidden).',
        evidence: [elementOf(BUTTON), measure(11), { kind: 'screenshot', ref: 'espacement.png' }],
      },
    ]);
  });

  it('texte qui déborde en hauteur : text-spacing-overflow', () => {
    const [finding] = analyze(probe([overflow(BOX, 'vertical', 'visible', 32)]), {
      kind: 'spacing',
    }).findings;
    expect([finding?.ruleId, finding?.message]).toEqual([
      'text-spacing-overflow',
      'Avec les espacements de texte agrandis, le texte de <div> « Un texte de deux lignes » déborde de sa boîte de 32 px en hauteur : risque de chevauchement.',
    ]);
  });

  it('élément sans nom : désigné par son sélecteur', () => {
    const anonymous = target(2, 'vide', '');
    const [finding] = analyze(probe([overflow(anonymous, 'vertical', 'clip', 5)]), {
      kind: 'spacing',
    }).findings;
    expect(finding?.message).toBe(
      'Avec les espacements de texte agrandis, le texte de <div> « #vide » est coupé : 5 px masqués en hauteur (overflow: hidden).',
    );
  });

  it('plusieurs éléments : un constat chacun, dans l’ordre du relevé', () => {
    const result = analyze(
      probe([overflow(BOX, 'vertical', 'clip', 32), overflow(BUTTON, 'horizontal', 'visible', 4)]),
      { kind: 'spacing' },
    );
    expect(result.findings.map((f) => [f.ruleId, f.evidence[0]])).toEqual([
      ['text-spacing-clipped', elementOf(BOX)],
      ['text-spacing-overflow', elementOf(BUTTON)],
    ]);
  });
});

describe('analyzeTextFit : plus de 10 éléments', () => {
  const ten = Array.from({ length: 10 }, (_, i) =>
    overflow(target(10 + i, `b${i}`, `Boîte ${i}`), 'vertical', 'clip', 20),
  );

  it('chaque message cite le total', () => {
    const result = analyze(probe(ten, 14), { kind: 'spacing' });
    expect(result.findings).toHaveLength(10);
    expect(
      result.findings.every((f) => f.message.endsWith('(14 éléments concernés, 10 relevés).')),
    ).toBe(true);
    expect(result.findings[0]?.message).toBe(
      'Avec les espacements de texte agrandis, le texte de <div> « Boîte 0 » est coupé : 20 px masqués en hauteur (overflow: hidden) (14 éléments concernés, 10 relevés).',
    );
  });

  it('10 exactement : pas de total', () => {
    const result = analyze(probe(ten, 10), { kind: 'zoom' });
    expect(result.findings.some((f) => f.message.includes('concernés'))).toBe(false);
  });
});
