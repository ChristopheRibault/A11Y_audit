import { describe, expect, it } from 'vitest';
import { detectorResultSchema, type DetectorResult } from '../../../model/index.ts';
import { analyzeSkipLink } from './analyze.ts';
import type { SkipLinkProbe } from './probe.ts';
import { candidate, target } from './test-helpers.ts';

const SKIP = target(0, 'evitement', 'Aller au contenu');
const NAV = target(1, 'n1', 'Un');
const INSIDE = target(2, 'm1', 'Article');

const linkEvidence = {
  kind: 'element',
  selector: '#evitement',
  html: '<a id="evitement">Aller au contenu</a>',
};
const mainEvidence = { kind: 'element', selector: '#contenu', html: '<main id="contenu"></main>' };

/** Relevé d'une page saine : lien choisi, cible = main, Tab part de la cible. */
function probe(partial: Partial<SkipLinkProbe> = {}): SkipLinkProbe {
  return {
    reached: [SKIP, NAV],
    candidates: [candidate(SKIP, 'contenu')],
    chosen: 0,
    activation: { next: INSIDE, position: 'inside' },
    ...partial,
  };
}

function analyze(input: SkipLinkProbe): DetectorResult {
  const result = analyzeSkipLink(input);
  expect(detectorResultSchema.parse(result)).toEqual(result);
  return result;
}

const base = { criterion: '12.7', detector: 'skip-link' };

describe('analyzeSkipLink : sans défaut', () => {
  it('lien visible au focus, cible = main, Tab part de la cible : aucun constat', () => {
    expect(analyze(probe())).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });

  it.each(['contains', 'inside'] as const)(
    'cible qui %s la zone principale : aucun constat',
    (relation) => {
      const result = analyze(
        probe({ candidates: [candidate(SKIP, 'contenu', { targetVsMain: relation })] }),
      );
      expect(result.findings).toEqual([]);
    },
  );

  it('Tab atteint un élément après la cible (ou body) : fonctionnel', () => {
    expect(analyze(probe({ activation: { next: 'body', position: 'after' } })).findings).toEqual(
      [],
    );
  });

  it('page sans zone principale : la cible n’est pas jugée', () => {
    const result = analyze(
      probe({ candidates: [candidate(SKIP, 'contenu', { targetVsMain: 'no-main' })] }),
    );
    expect(result.findings).toEqual([]);
  });

  it('rien de focalisable : aucun constat', () => {
    const result = analyze({ reached: [], candidates: [], chosen: null, activation: null });
    expect(result).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });
});

describe('analyzeSkipLink : constats', () => {
  it('aucun lien d’évitement parmi les éléments atteints : review 12.7.1, preuve = premier élément', () => {
    const result = analyze({
      reached: [NAV, INSIDE],
      candidates: [],
      chosen: null,
      activation: null,
    });
    expect(result.findings).toEqual([
      {
        ...base,
        test: '12.7.1',
        ruleId: 'skip-link-missing',
        level: 'review',
        message:
          "Aucun lien d'évitement parmi les 2 premiers éléments atteints au clavier (premier : <a> « Un »).",
        evidence: [{ kind: 'element', selector: '#n1', html: '<a id="n1">Un</a>' }],
      },
    ]);
  });

  it('cible absente : certain 12.7.2, pas de jugement sur l’activation ni la zone', () => {
    const result = analyze(
      probe({
        candidates: [candidate(SKIP, 'contenu', { target: null, targetVsMain: null })],
        activation: null,
      }),
    );
    expect(result.findings).toEqual([
      {
        ...base,
        test: '12.7.2',
        ruleId: 'skip-link-target-missing',
        level: 'certain',
        message: "Le lien d'évitement « Aller au contenu » mène à #contenu, absent de la page.",
        evidence: [linkEvidence],
      },
    ]);
  });

  it('Tab repart d’avant la cible après activation : certain 12.7.2, élément suivant cité', () => {
    const result = analyze(probe({ activation: { next: NAV, position: 'before' } }));
    expect(result.findings).toEqual([
      {
        ...base,
        test: '12.7.2',
        ruleId: 'skip-link-not-functional',
        level: 'certain',
        message:
          "Après activation du lien d'évitement « Aller au contenu », la tabulation ne part pas de sa cible (élément suivant : « Un »).",
        evidence: [linkEvidence, mainEvidence],
      },
    ]);
  });

  it('lien invisible au focus : review 12.7.2', () => {
    const result = analyze(
      probe({ candidates: [candidate(SKIP, 'contenu', { visibleOnFocus: false })] }),
    );
    expect(result.findings).toEqual([
      {
        ...base,
        test: '12.7.2',
        ruleId: 'skip-link-hidden',
        level: 'review',
        message: "Le lien d'évitement « Aller au contenu » n'est pas visible quand il a le focus.",
        evidence: [linkEvidence],
      },
    ]);
  });

  it('cible hors de la zone principale : review 12.7.1', () => {
    const footer = target(101, 'pied', 'Mentions légales', 'footer');
    const result = analyze(
      probe({
        candidates: [candidate(SKIP, 'pied', { target: footer, targetVsMain: 'unrelated' })],
      }),
    );
    expect(result.findings).toEqual([
      {
        ...base,
        test: '12.7.1',
        ruleId: 'skip-link-target-not-main',
        level: 'review',
        message:
          "Le lien d'évitement « Aller au contenu » mène à #pied, hors de la zone de contenu principal (main).",
        evidence: [
          linkEvidence,
          {
            kind: 'element',
            selector: '#pied',
            html: '<footer id="pied">Mentions légales</footer>',
          },
        ],
      },
    ]);
  });

  it('défauts cumulés, dans l’ordre : fonctionnement, visibilité, cible', () => {
    const footer = target(101, 'pied', '', 'footer');
    const result = analyze(
      probe({
        candidates: [
          candidate(SKIP, 'pied', {
            visibleOnFocus: false,
            target: footer,
            targetVsMain: 'unrelated',
          }),
        ],
        activation: { next: NAV, position: 'before' },
      }),
    );
    expect(result.findings.map((f) => f.ruleId)).toEqual([
      'skip-link-not-functional',
      'skip-link-hidden',
      'skip-link-target-not-main',
    ]);
  });

  it('le lien choisi est examiné, pas le premier candidat', () => {
    const menu = target(3, 'vers-menu', 'Menu');
    const result = analyze(
      probe({
        reached: [menu, SKIP],
        candidates: [
          candidate(menu, 'menu', { visibleOnFocus: false, targetVsMain: 'unrelated' }),
          candidate(SKIP, 'contenu'),
        ],
        chosen: 1,
      }),
    );
    expect(result.findings).toEqual([]);
  });

  it('élément suivant sans nom : son sélecteur', () => {
    const unnamed = target(4, 'sans-nom', '', 'div');
    const [first] = analyze(probe({ activation: { next: unnamed, position: 'before' } })).findings;
    expect(first?.message).toContain('(élément suivant : « #sans-nom »)');
  });
});
