import { describe, expect, it } from 'vitest';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import type { FocusTarget } from '../focus-tool.ts';
import { probeSkipLink, type SkipLinkProbe } from './probe.ts';

const sel = (t: FocusTarget | 'body') => (t === 'body' ? 'body' : t.selector);

/** Résumé comparable d'un relevé : sélecteurs seulement. */
function summarize(probe: SkipLinkProbe) {
  return {
    reached: probe.reached.map(sel),
    candidates: probe.candidates.map((c) => ({
      link: c.link.selector,
      fragment: c.fragment,
      visibleOnFocus: c.visibleOnFocus,
      target: c.target?.selector ?? null,
      targetVsMain: c.targetVsMain,
    })),
    chosen: probe.chosen,
    activation:
      probe.activation === null
        ? null
        : { next: sel(probe.activation.next), position: probe.activation.position },
  };
}

async function probeFixture(name: string) {
  const { page } = await useDetectorContext(`skip-link/${name}`);
  return summarize(await probeSkipLink(page));
}

const STANDARD = {
  reached: ['#evitement', '#n1', '#n2', '#m1'],
  candidates: [
    {
      link: '#evitement',
      fragment: 'contenu',
      visibleOnFocus: true,
      target: '#contenu',
      targetVsMain: 'is',
    },
  ],
  chosen: 0,
  activation: { next: '#m1', position: 'inside' },
};

describe('probeSkipLink : relevés réels des fixtures', () => {
  it.each([
    // Masqué hors écran, visible au focus : la visibilité est mesurée quand il a le focus.
    { fixture: 'healthy.html', summary: STANDARD },
    { fixture: 'visible.html', summary: STANDARD },
    { fixture: 'absolute-href.html', summary: STANDARD },
    {
      fixture: 'quick-access.html',
      summary: {
        reached: ['#vers-menu', '#vers-contenu', '#vers-recherche', '#n1', '#q'],
        candidates: [
          {
            link: '#vers-menu',
            fragment: 'menu',
            visibleOnFocus: true,
            target: '#menu',
            targetVsMain: 'unrelated',
          },
          {
            link: '#vers-contenu',
            fragment: 'contenu',
            visibleOnFocus: true,
            target: '#contenu',
            targetVsMain: 'is',
          },
          {
            link: '#vers-recherche',
            fragment: 'recherche',
            visibleOnFocus: true,
            target: '#recherche',
            targetVsMain: 'unrelated',
          },
        ],
        chosen: 1,
        activation: { next: '#m1', position: 'inside' },
      },
    },
    {
      // Cible <a name> vide dans main : Tab atteint l'élément qui la suit.
      fixture: 'named-anchor.html',
      summary: {
        ...STANDARD,
        candidates: [
          {
            link: '#evitement',
            fragment: 'contenu',
            visibleOnFocus: true,
            target: 'body > main:nth-of-type(1) > a:nth-of-type(1)',
            targetVsMain: 'inside',
          },
        ],
        activation: { next: '#m1', position: 'after' },
      },
    },
    {
      fixture: 'missing.html',
      summary: {
        reached: ['#n1', '#n2', '#n3', '#m1', '#m2'],
        candidates: [],
        chosen: null,
        activation: null,
      },
    },
    {
      // Lien en 7e position : hors des 5 premiers appuis.
      fixture: 'late.html',
      summary: {
        reached: ['#n1', '#n2', '#n3', '#n4', '#n5'],
        candidates: [],
        chosen: null,
        activation: null,
      },
    },
    {
      fixture: 'target-missing.html',
      summary: {
        ...STANDARD,
        candidates: [
          {
            link: '#evitement',
            fragment: 'contenu',
            visibleOnFocus: true,
            target: null,
            targetVsMain: null,
          },
        ],
        activation: null,
      },
    },
    {
      // Activation annulée : Tab repart du lien, vers la navigation.
      fixture: 'broken.html',
      summary: { ...STANDARD, activation: { next: '#n1', position: 'before' } },
    },
    {
      fixture: 'sr-only.html',
      summary: {
        ...STANDARD,
        candidates: [{ ...STANDARD.candidates[0], visibleOnFocus: false }],
      },
    },
    {
      fixture: 'not-main.html',
      summary: {
        reached: ['#evitement', '#n1', '#n2', '#m1', '#f1'],
        candidates: [
          {
            link: '#evitement',
            fragment: 'pied',
            visibleOnFocus: true,
            target: '#pied',
            targetVsMain: 'unrelated',
          },
        ],
        chosen: 0,
        activation: { next: '#f1', position: 'inside' },
      },
    },
    // Cas ajoutés en phase de code (branches non exercées).
    {
      // « # » seul et fragment d'une autre page : aucun candidat.
      fixture: 'hash-only.html',
      summary: {
        reached: ['#haut', '#ailleurs', '#n1', '#n2', '#m1'],
        candidates: [],
        chosen: null,
        activation: null,
      },
    },
    {
      fixture: 'encoded.html',
      summary: {
        ...STANDARD,
        candidates: [{ ...STANDARD.candidates[0], fragment: 'résumé', target: '#résumé' }],
      },
    },
    {
      fixture: 'offscreen.html',
      summary: { ...STANDARD, candidates: [{ ...STANDARD.candidates[0], visibleOnFocus: false }] },
    },
    {
      fixture: 'wrapper.html',
      summary: {
        ...STANDARD,
        candidates: [{ ...STANDARD.candidates[0], targetVsMain: 'contains' }],
      },
    },
    {
      fixture: 'no-main.html',
      summary: {
        ...STANDARD,
        candidates: [{ ...STANDARD.candidates[0], targetVsMain: 'no-main' }],
      },
    },
    {
      fixture: 'thin.html',
      summary: { ...STANDARD, candidates: [{ ...STANDARD.candidates[0], visibleOnFocus: false }] },
    },
    {
      fixture: 'transparent.html',
      summary: { ...STANDARD, candidates: [{ ...STANDARD.candidates[0], visibleOnFocus: false }] },
    },
    {
      // 5 appuis sur deux éléments : chacun n'est compté qu'une fois.
      fixture: 'short.html',
      summary: { ...STANDARD, reached: ['#evitement', '#m1'] },
    },
    {
      fixture: 'empty.html',
      summary: { reached: [], candidates: [], chosen: null, activation: null },
    },
  ])('$fixture', async ({ fixture, summary }) => {
    expect(await probeFixture(fixture)).toEqual(summary);
  });
});

describe('probeSkipLink : détail', () => {
  it('lien décrit comme en 2.2 : nom, balise, extrait', async () => {
    const { page } = await useDetectorContext('skip-link/healthy.html');
    const probe = await probeSkipLink(page);
    expect(probe.candidates[0]?.link).toMatchObject({ tag: 'a', name: 'Aller au contenu' });
    expect(probe.candidates[0]?.link.html).toBe(
      '<a id="evitement" class="skip" href="#contenu">Aller au contenu</a>',
    );
  });
});
