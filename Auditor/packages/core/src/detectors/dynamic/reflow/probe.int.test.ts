import { describe, expect, it } from 'vitest';
import { MAX_EXCERPT_LENGTH } from '../../../model/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { probeReflow, type ReflowProbe } from './probe.ts';

/** Résumé comparable d'un relevé : sans largeurs de texte, qui dépendent des polices. */
function summarize(probe: ReflowProbe) {
  return {
    overflows: probe.overflows,
    viewportOverflow: probe.viewportOverflow,
    writingMode: probe.writingMode,
    offenders: probe.offenders.map((o) => [o.element.selector, o.cause, o.exception]),
    offendersTotal: probe.offendersTotal,
  };
}

async function probeFixture(name: string) {
  const { page } = await useDetectorContext(`reflow/${name}`);
  return probeReflow(page);
}

const NONE = {
  overflows: false,
  viewportOverflow: 'scroll',
  writingMode: 'horizontal',
  offenders: [],
  offendersTotal: 0,
};

/** Page qui défile, fenêtre défilante, écriture horizontale. */
const scrolls = (offenders: [string, 'box' | 'content', string | null][]) => ({
  overflows: true,
  viewportOverflow: 'scroll',
  writingMode: 'horizontal',
  offenders,
  offendersTotal: offenders.length,
});

describe('probeReflow : relevés réels des fixtures', () => {
  it.each([
    { fixture: 'healthy.html', summary: NONE },
    // Les media queries s'appliquent au redimensionnement, sans rechargement.
    { fixture: 'media-query.html', summary: NONE },
    // Débordement contenu dans un conteneur défilant : la page ne défile pas.
    { fixture: 'scroll-container.html', summary: NONE },
    // Débordement vers la gauche : inatteignable, ne fait pas défiler.
    { fixture: 'offscreen-left.html', summary: NONE },
    // Élément fixe : ne fait pas défiler la page.
    { fixture: 'fixed.html', summary: NONE },
    // 1 px de plus que la fenêtre : arrondi toléré.
    { fixture: 'one-pixel.html', summary: { ...NONE, overflows: false } },
    // Le conteneur seul, pas ses descendants (plus extérieur gardé).
    { fixture: 'fixed-width.html', summary: scrolls([['#cadre', 'box', null]]) },
    // Aucune boîte ne dépasse : le paragraphe dont le contenu dépasse (le plus intérieur : pas l'article) ;
    // ni le conteneur défilant, ni le bloc étroit dont le contenu reste dans la fenêtre.
    { fixture: 'long-word.html', summary: scrolls([['#adresse', 'content', null]]) },
    { fixture: 'transform.html', summary: scrolls([['#decale', 'box', null]]) },
    { fixture: 'data-table.html', summary: scrolls([['#horaires', 'box', 'table']]) },
    { fixture: 'wide-image.html', summary: scrolls([['#panorama', 'box', 'img']]) },
    { fixture: 'code.html', summary: scrolls([['#exemple', 'content', 'pre']]) },
    // Exception portée par un ancêtre.
    { fixture: 'table-cell.html', summary: scrolls([['#cellule', 'box', 'table']]) },
    // Ni le lien hors écran, ni le contenu défilant, ni le bandeau fixe.
    {
      fixture: 'mixed.html',
      summary: scrolls([
        ['#cadre', 'box', null],
        ['#horaires', 'box', 'table'],
      ]),
    },
    {
      fixture: 'clipped.html',
      summary: { ...scrolls([['#cadre', 'box', null]]), viewportOverflow: 'clip' },
    },
    // La page défile, mais les éléments responsables sont invisibles (visibility, opacity) : aucun désigné.
    { fixture: 'invisible.html', summary: scrolls([]) },
    { fixture: 'chart.html', summary: scrolls([['#graphique', 'box', 'img']]) },
    // Largeur posée par un script à l'image suivant le redimensionnement : mesurée après.
    { fixture: 'resize-script.html', summary: scrolls([['#cadre', 'box', null]]) },
    { fixture: 'shadow.html', summary: scrolls([['#hote >> #interne', 'box', null]]) },
    { fixture: 'vertical.html', summary: { ...NONE, writingMode: 'vertical' } },
  ])('$fixture', async ({ fixture, summary }) => {
    expect(summarize(await probeFixture(fixture))).toEqual(summary);
  });
});

describe('probeReflow : mesures', () => {
  it('fenêtre de 320 × 256, laissée à cette taille après le relevé', async () => {
    const { page } = await useDetectorContext('reflow/healthy.html');
    const probe = await probeReflow(page);
    expect(probe.viewport).toEqual({ width: 320, height: 256 });
    expect(page.viewportSize()).toEqual({ width: 320, height: 256 });
    expect([probe.clientWidth, probe.scrollWidth]).toEqual([320, 320]);
  });

  it('conteneur de 960 px sans marge : contenu de 960 px, 640 px au-delà du bord', async () => {
    const probe = await probeFixture('fixed-width.html');
    expect([probe.clientWidth, probe.scrollWidth]).toEqual([320, 960]);
    expect(probe.offenders[0]?.overflowBy).toBe(640);
  });

  it('élément décrit comme dans le parcours clavier (sélecteur, balise, nom, extrait)', async () => {
    const probe = await probeFixture('transform.html');
    expect(probe.offenders[0]?.element).toMatchObject({
      selector: '#decale',
      tag: 'div',
      name: 'Décalé',
      html: '<div id="decale" style="transform:translateX(500px)">Décalé</div>',
    });
  });

  it('défilement remis à l’origine avant la mesure, et laissé à l’origine', async () => {
    const { page } = await useDetectorContext('reflow/fixed-width.html');
    await page.setViewportSize({ width: 320, height: 256 });
    await page.evaluate(() => {
      window.scrollTo(300, 0);
    });
    const probe = await probeReflow(page);
    expect(probe.offenders[0]?.overflowBy).toBe(640);
    expect(await page.evaluate(() => [window.scrollX, window.scrollY])).toEqual([0, 0]);
  });
});

describe('probeReflow : extraits', () => {
  it('code HTML très long : extrait tronqué à la longueur maximale, « … » compris', async () => {
    const probe = await probeFixture('huge.html');
    const html = probe.offenders[0]?.element.html ?? '';
    expect(html).toHaveLength(MAX_EXCERPT_LENGTH);
    expect(html.endsWith('…')).toBe(true);
  });
});

describe('probeReflow : plafond', () => {
  it('14 blocs trop larges : les 10 premiers dans l’ordre du document, total 14', async () => {
    const probe = await probeFixture('many.html');
    expect(probe.offenders.map((o) => o.element.selector)).toEqual(
      Array.from({ length: 10 }, (_, i) => `#b${i + 1}`),
    );
    expect(probe.offendersTotal).toBe(14);
  });
});
