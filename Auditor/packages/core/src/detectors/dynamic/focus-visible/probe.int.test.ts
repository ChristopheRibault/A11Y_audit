import { describe, expect, it } from 'vitest';
import { MAX_EXCERPT_LENGTH } from '../../../model/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import {
  probeFocusVisibility,
  type FocusVisibilityOptions,
  type FocusVisibilityProbe,
} from './probe.ts';

/** Résumé comparable d'un relevé : sélecteurs et issues. */
function summarize(probe: FocusVisibilityProbe) {
  return {
    checks: probe.checks.map((c) => [c.element.selector, c.outcome]),
    end: probe.end,
    framesSkipped: probe.framesSkipped,
  };
}

async function probeFixture(name: string, options?: FocusVisibilityOptions) {
  const { page } = await useDetectorContext(`focus-visible/${name}`);
  return probeFocusVisibility(page, options);
}

const cycle = (checks: [string, string][], framesSkipped = 0) => ({
  checks,
  end: 'cycle',
  framesSkipped,
});

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

describe('probeFocusVisibility : relevés réels des fixtures', () => {
  it.each([
    {
      fixture: 'healthy.html',
      summary: cycle([
        ['#l1', 'visible'],
        ['#l2', 'visible'],
        ['#svg-lien', 'visible'],
        ['#b1', 'visible'],
        ['#c1', 'visible'],
        ['#s1', 'visible'],
      ]),
    },
    {
      // Le curseur de saisie est masqué dans les captures : le champ sans style ne change pas.
      fixture: 'outline-none.html',
      summary: cycle([
        ['#l1', 'unchanged'],
        ['#l2', 'unchanged'],
        ['#b1', 'unchanged'],
        ['#c1', 'unchanged'],
      ]),
    },
    {
      // Fond, soulignement, ombre par transition différée d'une seconde (menée à son terme), contour du parent (:focus-within, à 20 px).
      fixture: 'custom.html',
      summary: cycle([
        ['#fond', 'visible'],
        ['#souligne', 'visible'],
        ['#ombre', 'visible'],
        ['#carte-lien', 'visible'],
      ]),
    },
    {
      fixture: 'mixed.html',
      summary: cycle([
        ['#l1', 'visible'],
        ['#l2', 'unchanged'],
        ['#l3', 'visible'],
      ]),
    },
    {
      // 1 × 1 px (sr-only) ; hors fenêtre à gauche ; 1 × 20 ; 20 × 1 ; au-dessus ; fixes sous et à droite de la fenêtre.
      fixture: 'hidden.html',
      summary: cycle([
        ['#evitement', 'hidden'],
        ['#hors-ecran', 'hidden'],
        ['#etroit', 'hidden'],
        ['#plat', 'hidden'],
        ['#haut', 'hidden'],
        ['#bas', 'hidden'],
        ['#droite', 'hidden'],
        ['#l1', 'visible'],
      ]),
    },
    {
      // Le parcours au clavier déclenche :focus-visible.
      fixture: 'focus-visible-only.html',
      summary: cycle([
        ['#l1', 'visible'],
        ['#l2', 'visible'],
      ]),
    },
    {
      fixture: 'shadow.html',
      summary: cycle([
        ['#avant', 'visible'],
        ['#hote >> #interne', 'unchanged'],
        ['#apres', 'visible'],
      ]),
    },
    {
      // Zone d'une carte cliquable : rectangle nul, on prend celui de l'image qui utilise sa carte (pas la première).
      fixture: 'image-map.html',
      summary: cycle([['#zone', 'visible']]),
    },
    {
      // Les liens du cadre (sans style de focus) ne sont pas examinés.
      fixture: 'frame.html',
      summary: cycle(
        [
          ['#avant', 'visible'],
          ['#apres', 'visible'],
        ],
        1,
      ),
    },
    {
      fixture: 'frame-trap.html',
      summary: { checks: [['#avant', 'visible']], end: 'frame', framesSkipped: 1 },
    },
    {
      // Focus retiré dès qu'il est reçu : body au milieu du parcours, qui continue (l2 relève du 7.3).
      fixture: 'focus-removed.html',
      summary: cycle([
        ['#l1', 'visible'],
        ['#l3', 'visible'],
      ]),
    },
    {
      // Deux body de suite au milieu du parcours (focus retiré deux fois) : ce n'est pas une fin,
      // les liens suivants sont examinés.
      fixture: 'focus-removed-twice.html',
      summary: cycle([
        ['#l1', 'visible'],
        ['#l4', 'unchanged'],
        ['#l5', 'visible'],
      ]),
    },
    {
      // Un body dès le premier appui, puis un élément : la page n'est pas vide.
      fixture: 'focus-removed-first.html',
      summary: cycle([['#l2', 'visible']]),
    },
    { fixture: 'empty.html', summary: { checks: [], end: 'empty', framesSkipped: 0 } },
    {
      // Spec 2.8 §4 : indicateur autour de la carte, hors de la zone ; la carte muette reste sans changement.
      fixture: 'enlarged-link.html',
      summary: cycle([
        ['#logement', 'visible'],
        ['#travail', 'visible'],
        ['#sans', 'unchanged'],
      ]),
    },
    {
      // Spec 2.8 §5 : pied de page sous le bandeau fixé ; la pastille du même en-tête fixé ne recouvre pas.
      fixture: 'cookie-banner.html',
      summary: cycle([
        ['#panier', 'visible'],
        ['#haut1', 'visible'],
        ['#haut2', 'visible'],
        ['#pied1', 'covered'],
        ['#pied2', 'covered'],
        ['#accepter', 'visible'],
        ['#refuser', 'unchanged'],
      ]),
    },
    {
      fixture: 'sticky-bar.html',
      summary: cycle([
        ['#premier', 'covered'],
        ['#suivant', 'visible'],
      ]),
    },
    {
      // Étiquette et coche posées sur leur champ, sans être fixées : pas un recouvrement.
      fixture: 'floating-label.html',
      summary: cycle([
        ['#nom', 'visible'],
        ['#cgu', 'visible'],
      ]),
    },
  ])('$fixture', async ({ fixture, summary }) => {
    const { probe } = await probeFixture(fixture);
    expect(summarize(probe)).toEqual(summary);
  });
});

describe('probeFocusVisibility : élément recouvert (spec 2.8 §5)', () => {
  it('élément recouvrant : le plus extérieur des fixés (le bandeau, pas son paragraphe)', async () => {
    const { probe } = await probeFixture('cookie-banner.html');
    const coveredBy = probe.checks
      .filter((c) => c.outcome === 'covered')
      .map((c) => [c.element.selector, c.coveredBy?.selector, c.coveredBy?.tag]);
    expect(coveredBy).toEqual([
      ['#pied1', '#cookies', 'div'],
      ['#pied2', '#cookies', 'div'],
    ]);
  });

  it('barre collante : désignée elle aussi', async () => {
    const { probe } = await probeFixture('sticky-bar.html');
    expect(probe.checks[0]?.coveredBy?.selector).toBe('#alerte');
  });

  it('seuls les éléments recouverts portent coveredBy', async () => {
    const { probe } = await probeFixture('cookie-banner.html');
    expect(probe.checks.filter((c) => c.outcome !== 'covered').some((c) => 'coveredBy' in c)).toBe(
      false,
    );
  });

  it('captures avec focus des éléments sans changement et des recouverts', async () => {
    const { screenshots } = await probeFixture('cookie-banner.html');
    expect([...screenshots.keys()].sort((a, b) => a - b)).toEqual([3, 4, 6]);
    expect([...(screenshots.get(3) ?? []).slice(0, 4)]).toEqual(PNG_SIGNATURE);
  });

  it('éléments fixés imbriqués : le plus extérieur désigné, extrait tronqué', async () => {
    const { probe } = await probeFixture('many-covered.html');
    const cover = probe.checks.find((c) => c.outcome === 'covered')?.coveredBy;
    expect(cover?.selector).toBe('#cookies');
    expect(cover?.html.length).toBe(MAX_EXCERPT_LENGTH);
    expect(cover?.html.endsWith('…')).toBe(true);
  });

  it('10 captures au plus par issue : 11 sans changement puis 12 recouverts', async () => {
    const { probe, screenshots } = await probeFixture('many-covered.html');
    expect(probe.checks.map((c) => c.outcome)).toEqual([
      ...Array<string>(11).fill('unchanged'),
      ...Array<string>(12).fill('covered'),
    ]);
    expect([...screenshots.keys()].sort((a, b) => a - b)).toEqual([
      ...Array.from({ length: 10 }, (_, i) => i),
      ...Array.from({ length: 10 }, (_, i) => 11 + i),
    ]);
  });
});

describe('probeFocusVisibility : limite', () => {
  it('maxElements : examen arrêté, fin « limit »', async () => {
    const { probe } = await probeFixture('many.html', { maxElements: 5 });
    expect(summarize(probe)).toEqual({
      checks: [1, 2, 3, 4, 5].map((i) => [`#l${i}`, 'unchanged']),
      end: 'limit',
      framesSkipped: 0,
    });
  });

  it('sans option : 100 éléments au plus (les 14 de la page sont tous examinés)', async () => {
    const { probe } = await probeFixture('many.html');
    expect([probe.checks.length, probe.end]).toEqual([14, 'cycle']);
  });
});

describe('probeFocusVisibility : captures', () => {
  it('éléments sans changement : capture PNG avec focus, indexée comme les éléments', async () => {
    const { screenshots } = await probeFixture('mixed.html');
    expect([...screenshots.keys()]).toEqual([1]);
    expect([...(screenshots.get(1) ?? []).slice(0, 4)]).toEqual(PNG_SIGNATURE);
  });

  it('capture de la zone : l’élément agrandi de 32 px de chaque côté, limité à la fenêtre', async () => {
    const { page } = await useDetectorContext('focus-visible/outline-none.html');
    const { screenshots } = await probeFocusVisibility(page);
    const rect = await page.evaluate(() => {
      const r = document.getElementById('l1')?.getBoundingClientRect();
      return r === undefined
        ? null
        : { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    });
    if (rect === null) throw new Error('#l1 introuvable');
    // Lien collé au bord gauche (8 px) : la marge s'arrête au bord de la fenêtre.
    const width = Math.min(1280, rect.right + 32) - Math.max(0, rect.left - 32);
    const height = Math.min(800, rect.bottom + 32) - Math.max(0, rect.top - 32);
    const png = Buffer.from(screenshots.get(0) ?? []);
    // Largeur et hauteur PNG : octets 16 à 23 (à 1 px près, arrondi de la zone).
    expect(Math.abs(png.readUInt32BE(16) - width)).toBeLessThanOrEqual(1);
    expect(Math.abs(png.readUInt32BE(20) - height)).toBeLessThanOrEqual(1);
  });

  it('10 captures au plus', async () => {
    const { screenshots } = await probeFixture('many.html');
    expect([...screenshots.keys()]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('page saine : aucune capture gardée', async () => {
    const { screenshots } = await probeFixture('healthy.html');
    expect(screenshots.size).toBe(0);
  });
});

describe('probeFocusVisibility : plafond d’appuis', () => {
  it('cadres créés sans fin : parcours arrêté au plafond d’appuis (sorties de cadre comprises), fin « limit »', async () => {
    const { probe } = await probeFixture('endless-frames.html', { maxPresses: 30 });
    expect(probe.end).toBe('limit');
    expect(probe.checks.map((c) => c.element.selector)).toEqual(['#debut']);
    expect(probe.framesSkipped).toBeGreaterThan(1);
  });

  it('sans option : plafond par défaut, le parcours se termine aussi (environ 2 s)', async () => {
    const { probe } = await probeFixture('endless-frames.html');
    expect(probe.end).toBe('limit');
  });
});
