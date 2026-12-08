import { describe, expect, it } from 'vitest';
import { detectorResultSchema, type Finding } from '../../../model/index.ts';
import { analyzeKeyboardWalk, MAX_UNREACHED_FINDINGS } from './analyze.ts';
import type { FocusTarget, KeyboardWalk, KeyPress } from './walk.ts';

/** Élément de parcours : sélecteur `#e<uid>`, extrait reconstitué. */
function target(uid: number, name: string, extra: Partial<FocusTarget> = {}): FocusTarget {
  const tag = extra.tag ?? 'button';
  return {
    uid,
    selector: `#e${uid}`,
    tag,
    name,
    html: `<${tag} id="e${uid}">${name}</${tag}>`,
    ...extra,
  };
}

/** Appui dont l'élément actif est le seul à avoir reçu le focus (cas ordinaire). */
const press = (active: FocusTarget | 'body', focused?: FocusTarget[]): KeyPress => ({
  active,
  focused: focused ?? (active === 'body' ? [] : [active]),
});

function walk(partial: Partial<KeyboardWalk> = {}): KeyboardWalk {
  return {
    start: null,
    presses: [],
    expected: [],
    modal: null,
    frames: 0,
    end: { kind: 'cycle' },
    ...partial,
  };
}

const A = target(0, 'Accueil', { tag: 'a' });
const B = target(1, 'Envoyer');
const C = target(2, 'Fin', { tag: 'a' });

/** Parcours complet de A, B, C, puis retour à A. */
const HEALTHY = walk({
  expected: [A, B, C],
  presses: [press(A), press(B), press(C), press('body'), press(A)],
});

const INCOMPLETE =
  'Parcours clavier interrompu (piège ou boucle) : éléments non atteints non recherchés (7.3).';

function analyze(input: KeyboardWalk, screenshotRef?: string) {
  const result = analyzeKeyboardWalk(input, screenshotRef === undefined ? {} : { screenshotRef });
  // Toujours un résultat valide pour l'orchestrateur.
  expect(detectorResultSchema.parse(result)).toEqual(result);
  return result;
}

const finding = (
  partial: Partial<Finding> & Pick<Finding, 'criterion' | 'ruleId' | 'message'>,
) => ({
  detector: 'keyboard',
  level: 'review',
  ...partial,
});

describe('analyzeKeyboardWalk : parcours sans défaut', () => {
  it('tour complet, tous les éléments atteints : aucun constat, aucun avertissement', () => {
    expect(analyze(HEALTHY)).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });

  it('rien de focalisable (empty) : aucun constat, aucun avertissement', () => {
    const result = analyze(
      walk({ presses: [press('body'), press('body')], end: { kind: 'empty' } }),
    );
    expect(result).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });

  it('départ sur un élément du milieu (autofocus) : le point de départ compte comme atteint', () => {
    const result = analyze(
      walk({
        start: B,
        expected: [A, B, C],
        presses: [press(C), press('body'), press(A), press(B)],
      }),
    );
    expect(result.findings).toEqual([]);
  });

  it('body en fin naturelle (aucun focusin pendant l’appui) : pas de focus retiré', () => {
    expect(analyze(HEALTHY).findings).toEqual([]);
  });

  it('élément atteint mais non attendu (zone défilante) : ignoré', () => {
    const scroller = target(9, '', { tag: 'div' });
    const result = analyze(
      walk({ expected: [A], presses: [press(A), press(scroller), press('body'), press(A)] }),
    );
    expect(result.findings).toEqual([]);
  });

  it('groupe radio : atteint par un autre bouton du groupe que celui attendu', () => {
    const r1 = target(3, 'Un', { tag: 'input', radioGroup: 'choix' });
    const r2 = target(4, 'Deux', { tag: 'input', radioGroup: 'choix' });
    const result = analyze(
      walk({ expected: [A, r1], presses: [press(A), press(r2), press('body'), press(A)] }),
    );
    expect(result.findings).toEqual([]);
  });
});

describe('analyzeKeyboardWalk : pièges (12.9)', () => {
  const stuckOn = (shiftTabExits: boolean, escapeExits: boolean | null) =>
    walk({
      expected: [A, B, C],
      presses: [press(A), press(B), press(B, []), press(B, []), press(B, [])],
      end: { kind: 'stuck', at: B, shiftTabExits, escapeExits },
    });

  it('bloqué, ni Maj+Tab ni Échap n’en sortent : certain, avec capture', () => {
    const result = analyze(stuckOn(false, false), 'keyboard/piege.png');
    expect(result.findings).toEqual([
      finding({
        criterion: '12.9',
        test: '12.9.1',
        ruleId: 'keyboard-trap',
        level: 'certain',
        message:
          'Piège au clavier : le focus reste sur « Envoyer » (Tab, Maj+Tab et Échap sans effet).',
        evidence: [
          { kind: 'element', selector: '#e1', html: '<button id="e1">Envoyer</button>' },
          { kind: 'screenshot', ref: 'keyboard/piege.png' },
        ],
      }),
    ]);
    // Parcours interrompu : le 7.3 n'est pas analysé (C n'est pas signalé).
    expect(result.warnings).toEqual([INCOMPLETE]);
  });

  it('sans capture : seule la preuve de l’élément', () => {
    const [trap] = analyze(stuckOn(false, false)).findings;
    expect(trap?.evidence).toEqual([
      { kind: 'element', selector: '#e1', html: '<button id="e1">Envoyer</button>' },
    ]);
  });

  it('Maj+Tab en sort (Échap non essayé) : review', () => {
    const result = analyze(stuckOn(true, null));
    expect(result.findings).toEqual([
      finding({
        criterion: '12.9',
        test: '12.9.1',
        ruleId: 'keyboard-trap',
        message:
          "Tab bloqué sur « Envoyer » ; Maj+Tab permet d'en sortir. À vérifier : l'utilisateur est-il informé de ce mécanisme ?",
        evidence: [{ kind: 'element', selector: '#e1', html: '<button id="e1">Envoyer</button>' }],
      }),
    ]);
    expect(result.warnings).toEqual([INCOMPLETE]);
  });

  it('Échap puis Tab en sort : review', () => {
    const [trap] = analyze(stuckOn(false, true)).findings;
    expect(trap).toMatchObject({
      level: 'review',
      ruleId: 'keyboard-trap',
      message:
        "Tab et Maj+Tab bloqués sur « Envoyer » ; Échap puis Tab permet d'en sortir. À vérifier : l'utilisateur est-il informé de ce mécanisme ?",
    });
  });

  it('boucle de focus : review, avec capture', () => {
    const result = analyze(
      walk({
        expected: [A, B, C],
        presses: [press(A), press(B), press(C), press(B)],
        end: { kind: 'loop', at: B },
      }),
      'keyboard/boucle.png',
    );
    expect(result.findings).toEqual([
      finding({
        criterion: '12.9',
        test: '12.9.1',
        ruleId: 'focus-loop',
        message:
          'Boucle de focus : le parcours revient sur « Envoyer » sans repasser par le premier élément.',
        evidence: [
          { kind: 'element', selector: '#e1', html: '<button id="e1">Envoyer</button>' },
          { kind: 'screenshot', ref: 'keyboard/boucle.png' },
        ],
      }),
    ]);
    expect(result.warnings).toEqual([INCOMPLETE]);
  });

  it('élément sans nom : le sélecteur le désigne dans le message', () => {
    const unnamed = target(5, '', { tag: 'div' });
    const [trap] = analyze(
      walk({
        presses: [press(unnamed), press(unnamed, []), press(unnamed, []), press(unnamed, [])],
        end: { kind: 'stuck', at: unnamed, shiftTabExits: false, escapeExits: false },
      }),
    ).findings;
    expect(trap?.message).toBe(
      'Piège au clavier : le focus reste sur « #e5 » (Tab, Maj+Tab et Échap sans effet).',
    );
  });
});

describe('analyzeKeyboardWalk : éléments non atteints et focus retiré (7.3, indicatifs)', () => {
  it('élément attendu jamais actif : review 7.3.1', () => {
    const result = analyze(
      walk({ expected: [A, B, C], presses: [press(A), press(C), press('body'), press(A)] }),
    );
    expect(result.findings).toEqual([
      finding({
        criterion: '7.3',
        test: '7.3.1',
        ruleId: 'focus-not-reached',
        message: 'Élément focalisable jamais atteint avec Tab : <button> « Envoyer ».',
        evidence: [{ kind: 'element', selector: '#e1', html: '<button id="e1">Envoyer</button>' }],
      }),
    ]);
    expect(result.warnings).toEqual([]);
  });

  it('focus reçu puis déplacé aussitôt par un script : le message le dit', () => {
    const [skipped] = analyze(
      walk({
        expected: [A, B, C],
        presses: [press(A), press(C, [B, C]), press('body'), press(A)],
      }),
    ).findings;
    expect(skipped).toMatchObject({
      criterion: '7.3',
      test: '7.3.1',
      ruleId: 'focus-not-reached',
      message:
        'Élément focalisable jamais atteint avec Tab : <button> « Envoyer » : il reçoit le focus puis un script le déplace aussitôt.',
    });
  });

  it('focus retiré (body après un focusin) : review 7.3.2, pas de 7.3.1 en plus', () => {
    const result = analyze(
      walk({
        expected: [A, B, C],
        presses: [press(A), press('body', [B]), press(C), press('body'), press(A)],
      }),
    );
    expect(result.findings).toEqual([
      finding({
        criterion: '7.3',
        test: '7.3.2',
        ruleId: 'focus-removed',
        message:
          "Le focus est retiré de « Envoyer » dès qu'il le reçoit (le focus revient au document).",
        evidence: [{ kind: 'element', selector: '#e1', html: '<button id="e1">Envoyer</button>' }],
      }),
    ]);
  });

  it(`plus de ${MAX_UNREACHED_FINDINGS} éléments non atteints : ${MAX_UNREACHED_FINDINGS} relevés, dans l’ordre du document, total dans le message`, () => {
    const missing = Array.from({ length: 12 }, (_, i) => target(10 + i, `Bouton ${i + 1}`));
    const result = analyze(
      walk({ expected: [A, ...missing], presses: [press(A), press('body'), press(A)] }),
    );
    expect(result.findings).toHaveLength(MAX_UNREACHED_FINDINGS);
    expect(result.findings.map((f) => f.message)).toEqual(
      missing
        .slice(0, MAX_UNREACHED_FINDINGS)
        .map(
          (m) =>
            `Élément focalisable jamais atteint avec Tab : <button> « ${m.name} » (12 éléments concernés, 10 relevés).`,
        ),
    );
  });

  it.each([
    ['stuck', { kind: 'stuck', at: A, shiftTabExits: true, escapeExits: null }],
    ['loop', { kind: 'loop', at: A }],
    ['limit', { kind: 'limit' }],
    ['frame', { kind: 'frame', at: A }],
  ] as const)('parcours %s (incomplet) : pas de constat 7.3', (_, end) => {
    const result = analyze(
      walk({ expected: [A, B, C], presses: [press(A), press('body', [B])], end }),
    );
    expect(result.findings.filter((f) => f.criterion === '7.3')).toEqual([]);
  });
});

describe('analyzeKeyboardWalk : Tab n’atteint rien alors que des éléments sont attendus', () => {
  it('empty avec éléments attendus : chacun non atteint (7.3.1), avertissement', () => {
    const result = analyze(
      walk({ expected: [A, B], presses: [press('body'), press('body')], end: { kind: 'empty' } }),
    );
    expect(result.findings.map((f) => [f.criterion, f.test, f.ruleId, f.message])).toEqual([
      [
        '7.3',
        '7.3.1',
        'focus-not-reached',
        'Élément focalisable jamais atteint avec Tab : <a> « Accueil ».',
      ],
      [
        '7.3',
        '7.3.1',
        'focus-not-reached',
        'Élément focalisable jamais atteint avec Tab : <button> « Envoyer ».',
      ],
    ]);
    expect(result.warnings).toEqual([
      "Tab n'atteint aucun élément alors que 2 sont attendus : la page n'est pas parcourable au clavier.",
    ]);
  });
});

describe('analyzeKeyboardWalk : avertissements', () => {
  it('cadres présents', () => {
    expect(analyze(walk({ ...HEALTHY, frames: 2 })).warnings).toEqual([
      "2 cadre(s) : leur contenu n'est pas parcouru au clavier.",
    ]);
  });

  it('modale ouverte au chargement : aucun constat, avertissement', () => {
    const modal = target(7, 'Cookies', { tag: 'div' });
    const result = analyze(walk({ ...HEALTHY, modal }));
    expect(result.findings).toEqual([]);
    expect(result.warnings).toEqual([
      'Boîte de dialogue modale ouverte au chargement : seul son contenu est parcouru.',
    ]);
  });

  it('limite d’appuis atteinte : le nombre d’appuis est cité', () => {
    const presses = [press(A), press(B), press(C)];
    expect(
      analyze(walk({ expected: [A, B, C], presses, end: { kind: 'limit' } })).warnings,
    ).toEqual([
      'Parcours clavier arrêté à la limite de 3 appuis : éléments non atteints non recherchés (7.3).',
    ]);
  });

  it('focus resté dans un cadre', () => {
    const frame = target(8, 'Carte', { tag: 'iframe' });
    expect(
      analyze(walk({ presses: [press(frame)], frames: 1, end: { kind: 'frame', at: frame } }))
        .warnings,
    ).toEqual([
      "1 cadre(s) : leur contenu n'est pas parcouru au clavier.",
      "Le focus n'est pas ressorti du cadre « Carte » : éléments non atteints non recherchés (7.3).",
    ]);
  });

  it('ordre : cadres, modale, parcours incomplet', () => {
    const modal = target(7, 'Cookies', { tag: 'div' });
    expect(
      analyze(walk({ presses: [press(A)], frames: 1, modal, end: { kind: 'loop', at: A } }))
        .warnings,
    ).toEqual([
      "1 cadre(s) : leur contenu n'est pas parcouru au clavier.",
      'Boîte de dialogue modale ouverte au chargement : seul son contenu est parcouru.',
      INCOMPLETE,
    ]);
  });
});
