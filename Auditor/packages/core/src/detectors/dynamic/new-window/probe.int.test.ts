import { describe, expect, it } from 'vitest';
import { MAX_EXCERPT_LENGTH } from '../../../model/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { probeNewWindows, type NewWindowProbe } from './probe.ts';

/** Chemin de l'URL (sans l'origine du serveur local), ou about:blank. */
const pathOf = (url: string) =>
  url.startsWith('http') ? new URL(url).pathname + new URL(url).search : url;

/** Résumé comparable : moment, chemin de l'URL, sélecteur de l'élément. */
const summarize = (probe: NewWindowProbe) =>
  probe.windows.map((w) => [w.moment, pathOf(w.url), w.element?.selector ?? null]);

/** Observation raccourcie : la minuterie des fixtures est de 500 ms. */
const OBSERVE_MS = 1000;

async function probe(name: string, options: { maxPresses?: number } = {}) {
  const { page } = await useDetectorContext(`new-window/${name}`);
  return { page, probe: await probeNewWindows(page, { observeMs: OBSERVE_MS, ...options }) };
}

const PUB = '/new-window/pub.html';

describe('probeNewWindows : relevés réels des fixtures', () => {
  it.each([
    // Lien target="_blank" et bouton jamais activés : aucune fenêtre.
    { fixture: 'healthy.html', windows: [] },
    { fixture: 'on-load.html', windows: [['load', PUB, null]] },
    // Minuterie de 500 ms : pendant l'observation (ou déjà ouverte à l'arrivée du détecteur).
    { fixture: 'on-timer.html', windows: [['load', PUB, null]] },
    { fixture: 'on-focus.html', windows: [['focus', PUB, '#offres']] },
    {
      // Fenêtre lente (800 ms avant la réponse) : attendue avant l'appui suivant.
      fixture: 'on-focus-slow.html',
      windows: [['focus', '/__test/delay/800/new-window/pub.html', '#offres']],
    },
    { fixture: 'script-click.html', windows: [['load', PUB, null]] },
    // Limite : ouverte puis refermée par la page avant l'arrivée du détecteur.
    { fixture: 'closed-quickly.html', windows: [] },
  ])('$fixture', async ({ fixture, windows }) => {
    const result = await probe(fixture);
    expect(summarize(result.probe)).toEqual(windows);
    expect(result.probe.windowsTotal).toBe(windows.length);
  });
});

describe('probeNewWindows : élément', () => {
  it('extrait HTML de l’élément tronqué comme partout ailleurs', async () => {
    const { probe: result } = await probe('on-focus-long.html');
    expect(result.windows[0]?.element?.html).toHaveLength(MAX_EXCERPT_LENGTH);
  });
});

describe('probeNewWindows : plafonds', () => {
  it('15 fenêtres au chargement : 10 relevées, total 15', async () => {
    const { probe: result } = await probe('many.html');
    expect(result.windows).toHaveLength(10);
    expect(result.windows.every((w) => w.moment === 'load')).toBe(true);
    expect(result.windowsTotal).toBe(15);
  });

  it('maxPresses : le parcours s’arrête avant l’élément qui ouvre la fenêtre', async () => {
    const { probe: result } = await probe('on-focus.html', { maxPresses: 1 });
    expect(result.windows).toEqual([]);
  });
});

describe('probeNewWindows : fenêtres fermées', () => {
  it.each(['on-load.html', 'on-focus.html', 'many.html'])(
    '%s : plus aucune fenêtre ouverte par la page après le relevé',
    async (fixture) => {
      const { page } = await probe(fixture);
      const others = page
        .context()
        .pages()
        .filter((p) => p !== page);
      const openers = await Promise.all(others.map((p) => p.opener()));
      expect(openers.filter((opener) => opener === page)).toEqual([]);
    },
  );
});
