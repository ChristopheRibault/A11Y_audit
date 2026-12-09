import { describe, expect, it } from 'vitest';
import { MAX_EXCERPT_LENGTH } from '../../../model/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { probeTextSpacing, probeTextZoom, type TextFitProbe } from './probe.ts';

/** Résumé comparable : sélecteur, axe, mode (les excédents dépendent des polices installées). */
const summarize = (probe: TextFitProbe) =>
  probe.overflows.map((o) => [o.element.selector, o.axis, o.mode]);

async function zoom(name: string) {
  const { page } = await useDetectorContext(`text-fit/${name}`);
  return probeTextZoom(page);
}

async function spacing(name: string) {
  const { page } = await useDetectorContext(`text-fit/${name}`);
  return probeTextSpacing(page);
}

const NONE: string[][] = [];

describe('probeTextZoom et probeTextSpacing : relevés réels des fixtures', () => {
  it.each([
    { fixture: 'healthy.html', zoom: NONE, spacing: NONE },
    { fixture: 'fixed-height-clip.html', zoom: NONE, spacing: [['#boite', 'vertical', 'clip']] },
    {
      fixture: 'fixed-height-overflow.html',
      zoom: NONE,
      spacing: [['#boite', 'vertical', 'visible']],
    },
    { fixture: 'button-ellipsis.html', zoom: NONE, spacing: [['#envoyer', 'horizontal', 'clip']] },
    // La feuille de test l'emporte sur le line-height: 1 !important de l'auteur.
    { fixture: 'important.html', zoom: NONE, spacing: [['#boite', 'vertical', 'clip']] },
    // Boîte défilante : le contenu reste atteignable.
    { fixture: 'scroll-box.html', zoom: NONE, spacing: NONE },
    // Texte déjà coupé avant la transformation : masqué à dessein.
    { fixture: 'already-clipped.html', zoom: NONE, spacing: NONE },
    { fixture: 'sr-only.html', zoom: NONE, spacing: NONE },
    // Menu replié à 0 px de haut.
    { fixture: 'collapsed.html', zoom: NONE, spacing: NONE },
    {
      // La carte coupe (gardée) ; #cadre déborde à cause de #interne (écarté, #interne gardé).
      fixture: 'nested.html',
      zoom: NONE,
      spacing: [
        ['#carte', 'vertical', 'clip'],
        ['#resume', 'vertical', 'visible'],
        ['#interne', 'vertical', 'visible'],
      ],
    },
    // Feuille injectée dans la racine fantôme.
    { fixture: 'shadow.html', zoom: NONE, spacing: [['#hote >> #boite', 'vertical', 'clip']] },
    {
      // Ni la galerie (pas de texte), ni le bloc de 900 px (body écarté : c'est la fenêtre qui défile).
      fixture: 'zoom-clip.html',
      zoom: [['#menu', 'vertical', 'clip']],
      spacing: NONE,
    },
    { fixture: 'zoom-overflow.html', zoom: [['#menu', 'vertical', 'visible']], spacing: NONE },
    // html et body à 100 % de la hauteur : c'est la fenêtre qui défile.
    { fixture: 'full-height.html', zoom: NONE, spacing: NONE },
    // Sous-menu fermé (visibility: hidden) : son texte n'est pas lu.
    { fixture: 'hidden-box.html', zoom: NONE, spacing: NONE },
    {
      // #enveloppe déborde à cause de #boite, dans la racine fantôme de son enfant : écartée.
      fixture: 'nested-shadow.html',
      zoom: NONE,
      spacing: [['#hote >> #boite', 'vertical', 'visible']],
    },
    { fixture: 'overflow-clip.html', zoom: NONE, spacing: [['#boite', 'vertical', 'clip']] },
    // Hauteur fixée à l'image qui suit le redimensionnement : mesurée après ce script.
    { fixture: 'resize-script.html', zoom: [['#bandeau', 'vertical', 'clip']], spacing: NONE },
    // Spec 2.8 §2 : bouton icône et étiquette 1 × 1 px affichés seulement sous 700 px.
    { fixture: 'breakpoint-only.html', zoom: NONE, spacing: NONE },
    // Spec 2.8 §3 : #contenu déborde à l'horizontale sans couper, la page défile (10.11).
    { fixture: 'page-scroll.html', zoom: NONE, spacing: NONE },
    // Spec 2.8 §9 : menu replié par une transition (mesuré à son terme), entrées en visibility:
    // hidden ; texte d'une étiquette sr-only rogné par sa boîte.
    { fixture: 'hidden-menu.html', zoom: NONE, spacing: NONE },
    // Seule l'image déborde de la carte et du bandeau : 10.4 et 10.12 portent sur le texte.
    { fixture: 'image-overflow.html', zoom: NONE, spacing: NONE },
    // Hauteur réduite par une transition de 300 ms : le texte n'est coupé qu'à son terme.
    { fixture: 'transition.html', zoom: [['#boite', 'vertical', 'clip']], spacing: NONE },
    { fixture: 'endless-animation.html', zoom: NONE, spacing: NONE },
    {
      // Débordements vers la gauche (droite à gauche) et vers le haut (colonne inversée).
      fixture: 'reverse.html',
      zoom: NONE,
      spacing: [
        ['#rtl', 'horizontal', 'clip'],
        ['#colonne', 'vertical', 'clip'],
      ],
    },
  ])('$fixture', async ({ fixture, zoom: zoomed, spacing: spaced }) => {
    expect(summarize(await zoom(fixture))).toEqual(zoomed);
    expect(summarize(await spacing(fixture))).toEqual(spaced);
  });
});

describe('probeTextSpacing : politique de sécurité stricte', () => {
  it('csp.html : une balise <style> ajoutée est bloquée, la feuille construite passe', async () => {
    const { page } = await useDetectorContext('text-fit/csp.html');
    await expect(page.addStyleTag({ content: '#boite { color: red; }' })).rejects.toThrow();
    expect(summarize(await probeTextSpacing(page))).toEqual([['#boite', 'vertical', 'clip']]);
  });
});

describe('probeTextZoom et probeTextSpacing : mesures', () => {
  it('élément décrit comme dans le parcours clavier, excédent positif arrondi', async () => {
    const { overflows } = await spacing('fixed-height-clip.html');
    expect(overflows[0]?.element).toMatchObject({ selector: '#boite', tag: 'div' });
    expect(Number.isInteger(overflows[0]?.excess)).toBe(true);
    expect(overflows[0]?.excess).toBeGreaterThan(1);
  });

  it('extrait HTML tronqué comme partout ailleurs', async () => {
    const { overflows } = await spacing('long-text.html');
    expect(overflows[0]?.element.selector).toBe('#boite');
    expect(overflows[0]?.element.html.length).toBe(MAX_EXCERPT_LENGTH);
    expect(overflows[0]?.element.html.endsWith('…')).toBe(true);
  });

  it('zoom : fenêtre laissée à 640 × 400 après le relevé', async () => {
    const { page } = await useDetectorContext('text-fit/healthy.html');
    await probeTextZoom(page);
    expect(page.viewportSize()).toEqual({ width: 640, height: 400 });
  });

  it('espacement : la fenêtre reste à 1280 × 800', async () => {
    const { page } = await useDetectorContext('text-fit/healthy.html');
    await probeTextSpacing(page);
    expect(page.viewportSize()).toEqual({ width: 1280, height: 800 });
  });
});

describe('probeTextSpacing : plafond', () => {
  it('14 boîtes qui coupent : les 10 premières dans l’ordre du document, total 14', async () => {
    const probe = await spacing('many.html');
    expect(probe.overflows.map((o) => o.element.selector)).toEqual(
      Array.from({ length: 10 }, (_, i) => `#b${i + 1}`),
    );
    expect(probe.overflowsTotal).toBe(14);
  });
});
