import { describe, expect, it } from 'vitest';
import { detectorResultSchema, type DetectorResult } from '../../../model/index.ts';
import type { FocusTarget } from '../focus-tool.ts';
import { analyzeFocusVisibility, type FocusVisibilityAnalysisOptions } from './analyze.ts';
import type { FocusCheck, FocusVisibilityProbe } from './probe.ts';

function target(uid: number, id: string, name: string, tag = 'a'): FocusTarget {
  return { uid, selector: `#${id}`, tag, name, html: `<${tag} id="${id}">${name}</${tag}>` };
}

const check = (element: FocusTarget, outcome: FocusCheck['outcome']): FocusCheck => ({
  element,
  outcome,
});

const BANNER: FocusTarget = {
  uid: 50,
  selector: '#cookies',
  tag: 'div',
  name: 'Ce site utilise des cookies…',
  html: '<div id="cookies">Ce site utilise des cookies…</div>',
};

const covered = (element: FocusTarget, by: FocusTarget = BANNER): FocusCheck => ({
  element,
  outcome: 'covered',
  coveredBy: by,
});

const ONE = target(0, 'l1', 'Un');
const TWO = target(1, 'l2', 'Deux');
const SKIP = target(2, 'evitement', 'Aller au contenu');

function probe(partial: Partial<FocusVisibilityProbe> = {}): FocusVisibilityProbe {
  return { checks: [check(ONE, 'visible')], end: 'cycle', framesSkipped: 0, ...partial };
}

function analyze(
  input: FocusVisibilityProbe,
  options?: FocusVisibilityAnalysisOptions,
): DetectorResult {
  const result = analyzeFocusVisibility(input, options);
  expect(detectorResultSchema.parse(result)).toEqual(result);
  return result;
}

const base = { criterion: '10.7', test: '10.7.1', detector: 'focus-visible', level: 'review' };
const elementOf = (t: FocusTarget) => ({ kind: 'element', selector: t.selector, html: t.html });

describe('analyzeFocusVisibility : sans défaut', () => {
  it('tous les éléments changent au focus : aucun constat, aucun avertissement', () => {
    expect(analyze(probe({ checks: [check(ONE, 'visible'), check(TWO, 'visible')] }))).toEqual({
      findings: [],
      notApplicable: [],
      warnings: [],
    });
  });

  it('rien de focalisable : aucun constat, aucun avertissement', () => {
    expect(analyze(probe({ checks: [], end: 'empty' }))).toEqual({
      findings: [],
      notApplicable: [],
      warnings: [],
    });
  });
});

describe('analyzeFocusVisibility : constats (toujours review)', () => {
  it('captures identiques : focus-not-visible, preuve = élément', () => {
    const result = analyze(probe({ checks: [check(ONE, 'visible'), check(TWO, 'unchanged')] }));
    expect(result.findings).toEqual([
      {
        ...base,
        ruleId: 'focus-not-visible',
        message:
          'Aucun changement visible autour de <a> « Deux » à la prise de focus : captures identiques avec et sans focus.',
        evidence: [elementOf(TWO)],
      },
    ]);
  });

  it('capture fournie pour cet élément : citée après l’élément', () => {
    const result = analyze(probe({ checks: [check(ONE, 'visible'), check(TWO, 'unchanged')] }), {
      screenshotRefs: new Map([[1, 'focus-1.png']]),
    });
    expect(result.findings[0]?.evidence).toEqual([
      elementOf(TWO),
      { kind: 'screenshot', ref: 'focus-1.png' },
    ]);
  });

  it('invisible au focus : focus-on-hidden-element, preuve = élément', () => {
    const result = analyze(probe({ checks: [check(SKIP, 'hidden'), check(ONE, 'visible')] }));
    expect(result.findings).toEqual([
      {
        ...base,
        ruleId: 'focus-on-hidden-element',
        message:
          '<a> « Aller au contenu » reçoit le focus sans être visible : taille nulle ou hors de la fenêtre.',
        evidence: [elementOf(SKIP)],
      },
    ]);
  });

  it('élément sans nom : désigné par son sélecteur', () => {
    const anonymous = target(3, 'vide', '', 'button');
    const [finding] = analyze(probe({ checks: [check(anonymous, 'unchanged')] })).findings;
    expect(finding?.message).toBe(
      'Aucun changement visible autour de <button> « #vide » à la prise de focus : captures identiques avec et sans focus.',
    );
  });

  it('les deux règles : sans changement d’abord, puis invisibles, chacune dans l’ordre du parcours', () => {
    const three = target(4, 'l3', 'Trois');
    const result = analyze(
      probe({
        checks: [
          check(SKIP, 'hidden'),
          check(ONE, 'unchanged'),
          check(TWO, 'visible'),
          check(three, 'unchanged'),
        ],
      }),
    );
    expect(result.findings.map((f) => [f.ruleId, f.evidence[0]])).toEqual([
      ['focus-not-visible', elementOf(ONE)],
      ['focus-not-visible', elementOf(three)],
      ['focus-on-hidden-element', elementOf(SKIP)],
    ]);
  });
});

describe('analyzeFocusVisibility : élément recouvert (spec 2.8 §5)', () => {
  it('covered : focus-covered, nomme l’élément fixé ; preuves = élément puis élément recouvrant', () => {
    const result = analyze(probe({ checks: [check(ONE, 'visible'), covered(TWO)] }));
    expect(result.findings).toEqual([
      {
        ...base,
        ruleId: 'focus-covered',
        message:
          "<a> « Deux » reçoit le focus sous un élément fixé (<div> « Ce site utilise des cookies… ») : la prise de focus n'est pas visible.",
        evidence: [elementOf(TWO), elementOf(BANNER)],
      },
    ]);
  });

  it('élément recouvrant sans nom : désigné par son sélecteur', () => {
    const bar: FocusTarget = { ...BANNER, selector: '#barre', name: '' };
    const [finding] = analyze(probe({ checks: [covered(ONE, bar)] })).findings;
    expect(finding?.message).toBe(
      "<a> « Un » reçoit le focus sous un élément fixé (<div> « #barre ») : la prise de focus n'est pas visible.",
    );
  });

  it('capture fournie : citée après les deux éléments', () => {
    const result = analyze(probe({ checks: [check(ONE, 'visible'), covered(TWO)] }), {
      screenshotRefs: new Map([[1, 'focus-1.png']]),
    });
    expect(result.findings[0]?.evidence).toEqual([
      elementOf(TWO),
      elementOf(BANNER),
      { kind: 'screenshot', ref: 'focus-1.png' },
    ]);
  });

  it('ordre : sans changement, recouverts, invisibles (chacun dans l’ordre du parcours)', () => {
    const three = target(4, 'l3', 'Trois');
    const four = target(5, 'l4', 'Quatre');
    const result = analyze(
      probe({
        checks: [covered(ONE), check(SKIP, 'hidden'), covered(four), check(three, 'unchanged')],
      }),
    );
    expect(result.findings.map((f) => [f.ruleId, f.evidence[0]])).toEqual([
      ['focus-not-visible', elementOf(three)],
      ['focus-covered', elementOf(ONE)],
      ['focus-covered', elementOf(four)],
      ['focus-on-hidden-element', elementOf(SKIP)],
    ]);
  });

  it('12 recouverts : 10 constats, total cité ; plafond propre à la règle', () => {
    const links = Array.from({ length: 12 }, (_, i) =>
      covered(target(10 + i, `p${i}`, `Pied ${i}`)),
    );
    const result = analyze(probe({ checks: [...links, check(ONE, 'unchanged')] }));
    const coveredFindings = result.findings.filter((f) => f.ruleId === 'focus-covered');
    expect(coveredFindings).toHaveLength(10);
    expect(coveredFindings[9]?.message).toBe(
      "<a> « Pied 9 » reçoit le focus sous un élément fixé (<div> « Ce site utilise des cookies… ») : la prise de focus n'est pas visible (12 éléments concernés, 10 relevés).",
    );
    expect(result.findings.filter((f) => f.ruleId === 'focus-not-visible')).toHaveLength(1);
  });
});

describe('analyzeFocusVisibility : plafond par règle', () => {
  const links = (count: number, outcome: FocusCheck['outcome']) =>
    Array.from({ length: count }, (_, i) => check(target(10 + i, `l${i}`, `Lien ${i}`), outcome));

  it('14 sans changement : 10 constats, chacun cite le total', () => {
    const result = analyze(probe({ checks: links(14, 'unchanged') }));
    expect(result.findings).toHaveLength(10);
    expect(result.findings[0]?.message).toBe(
      'Aucun changement visible autour de <a> « Lien 0 » à la prise de focus : captures identiques avec et sans focus (14 éléments concernés, 10 relevés).',
    );
    expect(
      result.findings.every((f) => f.message.endsWith('(14 éléments concernés, 10 relevés).')),
    ).toBe(true);
  });

  it('12 invisibles : 10 constats, total cité', () => {
    const result = analyze(probe({ checks: links(12, 'hidden') }));
    expect(result.findings).toHaveLength(10);
    expect(result.findings[9]?.message).toBe(
      '<a> « Lien 9 » reçoit le focus sans être visible : taille nulle ou hors de la fenêtre (12 éléments concernés, 10 relevés).',
    );
  });

  it('10 exactement : pas de total', () => {
    const result = analyze(probe({ checks: links(10, 'unchanged') }));
    expect(result.findings.some((f) => f.message.includes('concernés'))).toBe(false);
  });

  it('plafond propre à chaque règle', () => {
    const result = analyze(probe({ checks: [...links(11, 'unchanged'), ...links(2, 'hidden')] }));
    expect(result.findings.filter((f) => f.ruleId === 'focus-not-visible')).toHaveLength(10);
    expect(result.findings.filter((f) => f.ruleId === 'focus-on-hidden-element')).toHaveLength(2);
    expect(
      result.findings
        .filter((f) => f.ruleId === 'focus-on-hidden-element')
        .some((f) => f.message.includes('concernés')),
    ).toBe(false);
  });
});

describe('analyzeFocusVisibility : avertissements', () => {
  it('limite atteinte : seuls les N premiers éléments examinés', () => {
    const result = analyze(
      probe({ checks: [check(ONE, 'visible'), check(TWO, 'visible')], end: 'limit' }),
    );
    expect(result.warnings).toEqual([
      'Seuls les 2 premiers éléments atteints au clavier ont été examinés.',
    ]);
  });

  it('cadres traversés : contenu non examiné', () => {
    expect(analyze(probe({ framesSkipped: 2 })).warnings).toEqual([
      'Contenu de 2 cadre(s) non examiné (focus visible).',
    ]);
  });

  it('focus resté dans un cadre : parcours interrompu (et cadre compté)', () => {
    expect(analyze(probe({ end: 'frame', framesSkipped: 1 })).warnings).toEqual([
      'Contenu de 1 cadre(s) non examiné (focus visible).',
      "Le focus n'est pas ressorti d'un cadre : parcours interrompu.",
    ]);
  });
});
