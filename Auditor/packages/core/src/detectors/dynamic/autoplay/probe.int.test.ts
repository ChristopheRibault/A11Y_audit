import { describe, expect, it } from 'vitest';
import { MAX_EXCERPT_LENGTH } from '../../../model/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { probeAutoplay, type AutoplayProbe } from './probe.ts';

/** Observation raccourcie (le son différé de delayed.html part 500 ms après le chargement). */
const OBSERVE_MS = 1000;

const fileOf = (src: string) => src.split('/').pop() ?? '';

/** Résumé : sélecteur, origine, fichier, muet, volume, boucle, durée, contrôles. */
const summarize = (probe: AutoplayProbe) =>
  probe.candidates.map((c) => [
    c.element?.selector ?? null,
    c.trigger,
    fileOf(c.src),
    c.muted,
    c.volume,
    c.loop,
    c.duration,
    c.controls,
  ]);

async function probe(name: string) {
  const { page } = await useDetectorContext(`autoplay/${name}`);
  return probeAutoplay(page, { observeMs: OBSERVE_MS });
}

describe('probeAutoplay : relevés réels des fixtures', () => {
  it.each([
    // Lecteur sans autoplay, son lancé au clic (jamais cliqué) : aucun candidat.
    { fixture: 'healthy.html', candidates: [] },
    {
      fixture: 'attribute.html',
      candidates: [['#son', 'attribute', 'long.wav', false, 1, false, 4, false]],
    },
    {
      fixture: 'short.html',
      candidates: [['#son', 'attribute', 'court.wav', false, 1, false, 2, false]],
    },
    {
      fixture: 'short-loop.html',
      candidates: [['#son', 'attribute', 'court.wav', false, 1, true, 2, false]],
    },
    {
      // Attribut d'abord (ordre du document), puis appels de play() (ordre des appels).
      fixture: 'muted.html',
      candidates: [
        ['#son', 'attribute', 'long.wav', true, 1, false, 4, false],
        ['#volume-nul', 'script', 'long.wav', false, 0, false, 4, false],
      ],
    },
    {
      fixture: 'controls.html',
      candidates: [['#son', 'attribute', 'long.wav', false, 1, false, 4, true]],
    },
    {
      // Contrôles natifs sur un élément masqué : inutilisables.
      fixture: 'hidden-controls.html',
      candidates: [['#son', 'attribute', 'long.wav', false, 1, false, 4, false]],
    },
    {
      // new Audio() hors du DOM, puis élément du DOM lancé par script.
      fixture: 'script.html',
      candidates: [
        [null, 'script', 'long.wav', false, 1, false, 4, false],
        ['#jingle', 'script', 'long.wav', false, 1, false, 4, false],
      ],
    },
    {
      // Son lancé 500 ms après le chargement : pendant l'observation.
      fixture: 'delayed.html',
      candidates: [[null, 'script', 'long.wav', false, 1, false, 4, false]],
    },
    {
      fixture: 'shadow.html',
      candidates: [['#hote >> #son', 'attribute', 'long.wav', false, 1, false, 4, false]],
    },
  ])('$fixture', async ({ fixture, candidates }) => {
    expect(summarize(await probe(fixture))).toEqual(candidates);
  });
});

describe('probeAutoplay : élément', () => {
  it('extrait HTML tronqué comme partout ailleurs', async () => {
    const { candidates } = await probe('long-html.html');
    expect(candidates[0]?.element?.html).toHaveLength(MAX_EXCERPT_LENGTH);
    expect(candidates[0]?.element?.html.endsWith('…')).toBe(true);
  });
});

describe('probeAutoplay : source', () => {
  it('URL complète de la source', async () => {
    const { candidates } = await probe('attribute.html');
    expect(candidates[0]?.src).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/autoplay\/assets\/long\.wav$/);
  });
});
