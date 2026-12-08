import { describe, expect, it } from 'vitest';
import { detectorResultSchema, type DetectorResult } from '../../../model/index.ts';
import type { FocusTarget } from '../focus-tool.ts';
import { analyzeReflow, type ReflowAnalysisOptions } from './analyze.ts';
import type { ReflowException, ReflowOffender, ReflowProbe } from './probe.ts';

function target(uid: number, id: string, name: string, tag: string): FocusTarget {
  return { uid, selector: `#${id}`, tag, name, html: `<${tag} id="${id}">${name}</${tag}>` };
}

function offender(
  element: FocusTarget,
  overflowBy: number,
  extra: Partial<Omit<ReflowOffender, 'element' | 'overflowBy'>> = {},
): ReflowOffender {
  return { element, cause: 'box', overflowBy, exception: null, ...extra };
}

const WIDE = target(0, 'large', 'Bloc trop large', 'div');
const TABLE = target(1, 'tableau', 'Horaires', 'table');

/** Relevé d'une page qui défile : un bloc de 600 px (608 px de contenu). */
function probe(partial: Partial<ReflowProbe> = {}): ReflowProbe {
  return {
    viewport: { width: 320, height: 256 },
    writingMode: 'horizontal',
    clientWidth: 320,
    scrollWidth: 608,
    overflows: true,
    viewportOverflow: 'scroll',
    offenders: [offender(WIDE, 288)],
    offendersTotal: 1,
    ...partial,
  };
}

function analyze(input: ReflowProbe, options?: ReflowAnalysisOptions): DetectorResult {
  const result = analyzeReflow(input, options);
  expect(detectorResultSchema.parse(result)).toEqual(result);
  return result;
}

const base = { criterion: '10.11', test: '10.11.1', detector: 'reflow' };
const elementOf = (t: FocusTarget) => ({ kind: 'element', selector: t.selector, html: t.html });
const MEASURE = { kind: 'measure', name: 'scrollWidth', value: 608, unit: 'px', expected: '≤ 320' };

describe('analyzeReflow : sans défaut', () => {
  it('pas de débordement : aucun constat, aucun avertissement', () => {
    const result = analyze(
      probe({ scrollWidth: 320, overflows: false, offenders: [], offendersTotal: 0 }),
    );
    expect(result).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });

  it('pas de débordement, fenêtre qui coupe : aucun constat (rien ne dépasse)', () => {
    const result = analyze(
      probe({
        scrollWidth: 320,
        overflows: false,
        viewportOverflow: 'clip',
        offenders: [],
        offendersTotal: 0,
      }),
    );
    expect(result.findings).toEqual([]);
  });

  it('écriture verticale : aucun constat, avertissement 10.11.2 non vérifié (même si ça déborde)', () => {
    const result = analyze(probe({ writingMode: 'vertical' }));
    expect(result).toEqual({
      findings: [],
      notApplicable: [],
      warnings: [
        "Page en écriture verticale : le défilement à 256 px de haut (test 10.11.2) n'est pas vérifié.",
      ],
    });
  });
});

describe('analyzeReflow : la page défile horizontalement', () => {
  it('élément sans exception : certain, preuves = élément, mesure', () => {
    expect(analyze(probe()).findings).toEqual([
      {
        ...base,
        ruleId: 'reflow-horizontal-scroll',
        level: 'certain',
        message:
          'À 320 px de large, la page défile horizontalement : <div> « Bloc trop large » dépasse le bord droit de 288 px.',
        evidence: [elementOf(WIDE), MEASURE],
      },
    ]);
  });

  it('capture fournie : citée en dernière preuve', () => {
    const [finding] = analyze(probe(), { screenshotRef: 'reflow-320.png' }).findings;
    expect(finding?.evidence).toEqual([
      elementOf(WIDE),
      MEASURE,
      { kind: 'screenshot', ref: 'reflow-320.png' },
    ]);
  });

  it('débordement de contenu (mot trop long) : formulé comme un contenu qui dépasse', () => {
    const p = target(2, 'url', 'https://exemple.fr/…', 'p');
    const [finding] = analyze(
      probe({ scrollWidth: 1608, offenders: [offender(p, 1288, { cause: 'content' })] }),
    ).findings;
    expect(finding?.level).toBe('certain');
    expect(finding?.message).toBe(
      'À 320 px de large, la page défile horizontalement : <p> « https://exemple.fr/… » a un contenu qui dépasse le bord droit de 1288 px.',
    );
  });

  it('élément sans nom : désigné par son sélecteur', () => {
    const anonymous = target(3, 'vide', '', 'div');
    const [finding] = analyze(probe({ offenders: [offender(anonymous, 100)] })).findings;
    expect(finding?.message).toBe(
      'À 320 px de large, la page défile horizontalement : <div> « #vide » dépasse le bord droit de 100 px.',
    );
  });

  it('aucun élément trouvé : un seul constat certain, preuve = la mesure', () => {
    const result = analyze(probe({ offenders: [], offendersTotal: 0 }), {
      screenshotRef: 'reflow-320.png',
    });
    expect(result.findings).toEqual([
      {
        ...base,
        ruleId: 'reflow-horizontal-scroll',
        level: 'certain',
        message: 'À 320 px de large, la page défile horizontalement (largeur du contenu : 608 px).',
        evidence: [MEASURE, { kind: 'screenshot', ref: 'reflow-320.png' }],
      },
    ]);
    expect(result.warnings).toEqual([]);
  });
});

describe('analyzeReflow : cas particuliers du critère (review)', () => {
  it('tableau : review reflow-exception, admis s’il s’agit d’un tableau de données', () => {
    expect(
      analyze(probe({ offenders: [offender(TABLE, 580, { exception: 'table' })] })).findings,
    ).toEqual([
      {
        ...base,
        ruleId: 'reflow-exception',
        level: 'review',
        message:
          "À 320 px de large, <table> « Horaires » fait défiler la page horizontalement (580 px) : admis s'il s'agit d'un tableau de données (cas particulier du critère).",
        evidence: [elementOf(TABLE), MEASURE],
      },
    ]);
  });

  it.each<[ReflowException, string]>([
    ['img', "admis s'il s'agit d'une image ou d'un graphique (cas particulier du critère)"],
    ['picture', "admis s'il s'agit d'une image ou d'un graphique (cas particulier du critère)"],
    ['svg', "admis s'il s'agit d'une image ou d'un graphique (cas particulier du critère)"],
    ['canvas', "admis s'il s'agit d'une image ou d'un graphique (cas particulier du critère)"],
    ['map', "admis s'il s'agit d'une image ou d'un graphique (cas particulier du critère)"],
    ['video', "admis s'il s'agit d'une vidéo (cas particulier du critère)"],
    [
      'iframe',
      'admis si le contenu intégré exige deux dimensions (jeu, carte, interface à ascenseur horizontal…, cas particulier du critère)',
    ],
    [
      'object',
      'admis si le contenu intégré exige deux dimensions (jeu, carte, interface à ascenseur horizontal…, cas particulier du critère)',
    ],
    [
      'embed',
      'admis si le contenu intégré exige deux dimensions (jeu, carte, interface à ascenseur horizontal…, cas particulier du critère)',
    ],
    [
      'pre',
      "admis si les retours à la ligne du code ont du sens (le code n'est pas dans la liste des cas particuliers du RGAA : à juger)",
    ],
    [
      'code',
      "admis si les retours à la ligne du code ont du sens (le code n'est pas dans la liste des cas particuliers du RGAA : à juger)",
    ],
  ])('exception %s : raison propre', (exception, reason) => {
    const el = target(4, 'x', 'X', exception);
    const [finding] = analyze(probe({ offenders: [offender(el, 50, { exception })] })).findings;
    expect(finding?.level).toBe('review');
    expect(finding?.ruleId).toBe('reflow-exception');
    expect(finding?.message).toBe(
      `À 320 px de large, <${exception}> « X » fait défiler la page horizontalement (50 px) : ${reason}.`,
    );
  });

  it('exception portée par un ancêtre : l’ancêtre est cité', () => {
    const span = target(5, 'ligne', 'const x = 1;', 'span');
    const [finding] = analyze(
      probe({ offenders: [offender(span, 400, { cause: 'content', exception: 'pre' })] }),
    ).findings;
    expect(finding?.message).toBe(
      "À 320 px de large, <span> « const x = 1; » (dans <pre>) fait défiler la page horizontalement (400 px) : admis si les retours à la ligne du code ont du sens (le code n'est pas dans la liste des cas particuliers du RGAA : à juger).",
    );
  });

  it('un élément ordinaire et un tableau : un certain et un review, dans l’ordre du relevé', () => {
    const result = analyze(
      probe({
        offenders: [offender(WIDE, 288), offender(TABLE, 580, { exception: 'table' })],
        offendersTotal: 2,
      }),
    );
    expect(result.findings.map((f) => [f.level, f.ruleId])).toEqual([
      ['certain', 'reflow-horizontal-scroll'],
      ['review', 'reflow-exception'],
    ]);
  });
});

describe('analyzeReflow : fenêtre qui coupe (overflow-x hidden)', () => {
  const NAV = target(6, 'menu', 'Menu', 'nav');

  it('élément qui dépasse : review reflow-clipped', () => {
    expect(
      analyze(probe({ viewportOverflow: 'clip', offenders: [offender(NAV, 250)] })).findings,
    ).toEqual([
      {
        ...base,
        ruleId: 'reflow-clipped',
        level: 'review',
        message:
          "À 320 px de large, <nav> « Menu » dépasse le bord droit de 250 px : contenu coupé, inaccessible (overflow-x: hidden), sauf s'il est masqué à dessein (menu fermé…).",
        evidence: [elementOf(NAV), MEASURE],
      },
    ]);
  });

  it('élément d’exception : review reflow-clipped aussi (le contenu est coupé, pas défilant)', () => {
    const [finding] = analyze(
      probe({
        viewportOverflow: 'clip',
        offenders: [offender(TABLE, 580, { exception: 'table' })],
      }),
    ).findings;
    expect([finding?.level, finding?.ruleId]).toEqual(['review', 'reflow-clipped']);
  });

  it('contenu qui dépasse : formulé comme tel', () => {
    const p = target(7, 'url', 'adresse', 'p');
    const [finding] = analyze(
      probe({ viewportOverflow: 'clip', offenders: [offender(p, 90, { cause: 'content' })] }),
    ).findings;
    expect(finding?.message).toBe(
      "À 320 px de large, <p> « adresse » a un contenu qui dépasse le bord droit de 90 px : contenu coupé, inaccessible (overflow-x: hidden), sauf s'il est masqué à dessein (menu fermé…).",
    );
  });

  it('aucun élément trouvé : un seul constat review, preuve = la mesure', () => {
    expect(
      analyze(probe({ viewportOverflow: 'clip', offenders: [], offendersTotal: 0 })).findings,
    ).toEqual([
      {
        ...base,
        ruleId: 'reflow-clipped',
        level: 'review',
        message:
          "À 320 px de large, le contenu dépasse le bord droit (largeur du contenu : 608 px) : contenu coupé, inaccessible (overflow-x: hidden), sauf s'il est masqué à dessein (menu fermé…).",
        evidence: [MEASURE],
      },
    ]);
  });
});

describe('analyzeReflow : plus de 10 éléments', () => {
  it('chaque message cite le total', () => {
    const offenders = Array.from({ length: 10 }, (_, i) =>
      offender(target(10 + i, `b${i}`, `Bloc ${i}`, 'div'), 100),
    );
    const result = analyze(probe({ offenders, offendersTotal: 14 }));
    expect(result.findings).toHaveLength(10);
    expect(result.findings[0]?.message).toBe(
      'À 320 px de large, la page défile horizontalement : <div> « Bloc 0 » dépasse le bord droit de 100 px (14 éléments concernés, 10 relevés).',
    );
    expect(
      result.findings.every((f) => f.message.endsWith('(14 éléments concernés, 10 relevés).')),
    ).toBe(true);
  });

  it('10 éléments exactement : pas de total', () => {
    const offenders = Array.from({ length: 10 }, (_, i) =>
      offender(target(10 + i, `b${i}`, `Bloc ${i}`, 'div'), 100),
    );
    const result = analyze(probe({ offenders, offendersTotal: 10 }));
    expect(result.findings.some((f) => f.message.includes('concernés'))).toBe(false);
  });
});
