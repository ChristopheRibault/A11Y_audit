import { describe, expect, it } from 'vitest';
import { fixtureUrl, useFixture } from '../../../test-support/browser/index.ts';
import { collectSiteFeatures, type SiteFeatures } from './features.ts';

async function collect(options?: Parameters<typeof collectSiteFeatures>[1]): Promise<SiteFeatures> {
  const fixture = await useFixture('site/releve.html');
  return collectSiteFeatures(fixture.page, options);
}

describe('collectSiteFeatures : blocs de navigation (spec 4.2 §5.1)', () => {
  it('nav et role=navigation, dans l’ordre du document, racine fantôme comprise', async () => {
    const { navBlocks } = await collect();
    expect(navBlocks.map((b) => [b.selector, b.name, b.region, b.visible])).toEqual([
      ['#evitement', 'Accès rapide', 'none', true],
      ['#menu', 'Menu principal', 'header', true],
      ['#menu-mobile', 'Menu mobile', 'none', false],
      ['#ariane', "Fil d'Ariane", 'main', true],
      ['#hote >> #fantome', 'Menu fantôme', 'main', true],
      ['#pied', 'Pied de page', 'footer', true],
    ]);
  });

  it('liens : intitulé, adresse sans requête ni fragment, lien vers la page elle-même', async () => {
    const { navBlocks } = await collect();
    const [skip, menu] = navBlocks;
    expect(skip?.links).toEqual([
      { name: 'Aller au contenu', href: fixtureUrl('site/releve.html'), fragment: true },
    ]);
    expect(menu?.links).toEqual([
      { name: 'Accueil', href: fixtureUrl('site/accueil.html'), fragment: false },
      { name: 'Rubrique 1', href: fixtureUrl('site/rubrique-1.html'), fragment: false },
      { name: 'Rubrique 2', href: fixtureUrl('site/rubrique-2.html'), fragment: false },
    ]);
  });

  it('rectangle en coordonnées du document', async () => {
    const { navBlocks } = await collect();
    expect(navBlocks[1]?.rect).toEqual({ x: 0, y: 60, width: 1280, height: 40 });
  });
});

describe('collectSiteFeatures : accès (spec 4.2 §5.2, §5.3)', () => {
  it('recherche par un bouton : accès indirect', async () => {
    const { search } = await collect();
    expect(search).toMatchObject({
      kind: 'button',
      selector: '#ouvrir-recherche',
      name: 'Rechercher',
      region: 'header',
      visible: true,
      rect: { x: 1000, y: 10 },
    });
  });

  it('plan du site : le lien vers sitemap.xml, placé avant, est écarté', async () => {
    const { sitemap } = await collect();
    expect(sitemap).toMatchObject({
      kind: 'link',
      selector: '#plan',
      name: 'Plan du site',
      region: 'header',
      rect: { x: 20, y: 10 },
    });
  });

  it('recherche par un champ dans une zone role=search : le champ', async () => {
    const fixture = await useFixture('site/rubrique-1.html');
    const { search } = await collectSiteFeatures(fixture.page);
    expect(search).toMatchObject({
      kind: 'field',
      selector: '#q',
      name: 'Rechercher',
      region: 'header',
    });
  });

  it('page sans recherche : null', async () => {
    const fixture = await useFixture('site/sans-recherche.html');
    expect((await collectSiteFeatures(fixture.page)).search).toBeNull();
  });
});

describe('collectSiteFeatures : champs (spec 4.2 §5.4)', () => {
  it('champs visibles : nom accessible, type, name, autocomplete ; champ caché non relevé', async () => {
    const { fields } = await collect();
    expect(
      fields.map((f) => [f.selector, f.label, f.type, f.name, f.autocomplete, f.region]),
    ).toEqual([
      ['#courriel', 'Courriel', 'email', '', 'email', 'main'],
      ['#commentaire', 'Commentaire', 'textarea', '', '', 'main'],
      ['#ville', 'Ville', 'text', 'ville[0]', '', 'main'],
      ['#pays', 'Pays', 'select', 'pays', '', 'main'],
    ]);
  });

  it('valeurs saisies jamais relevées', async () => {
    const text = JSON.stringify(await collect());
    for (const secret of ['secret@exemple.fr', 'jeton-secret', 'texte-secret', 'France']) {
      expect(text).not.toContain(secret);
    }
  });
});

describe('collectSiteFeatures : ensemble du relevé', () => {
  it('rang commun à tous les éléments relevés, dans l’ordre du document', async () => {
    const features = await collect();
    const all = [
      ...features.navBlocks,
      ...features.fields,
      ...(features.search === null ? [] : [features.search]),
      ...(features.sitemap === null ? [] : [features.sitemap]),
    ].sort((a, b) => a.order - b.order);
    expect(all.map((e) => e.selector)).toEqual([
      '#evitement',
      '#plan',
      '#ouvrir-recherche',
      '#menu',
      '#menu-mobile',
      '#ariane',
      '#courriel',
      '#commentaire',
      '#ville',
      '#pays',
      '#hote >> #fantome',
      '#pied',
    ]);
    expect(features.warnings).toEqual([]);
  });

  it('plafonds : relevé limité, avertissements', async () => {
    const features = await collect({ maxNavBlocks: 2, maxLinksPerBlock: 2, maxFields: 2 });
    expect(features.navBlocks.map((b) => b.selector)).toEqual(['#evitement', '#menu']);
    expect(features.navBlocks[1]?.links).toHaveLength(2);
    expect(features.fields.map((f) => f.selector)).toEqual(['#courriel', '#commentaire']);
    expect(features.warnings).toEqual([
      'Relevé limité à 2 blocs de navigation (6 dans la page).',
      'Relevé limité à 2 liens par bloc de navigation (#menu : 3 liens).',
      'Relevé limité à 2 champs (4 dans la page).',
    ]);
  });

  it('la page n’est pas modifiée : axe-core retiré après le relevé', async () => {
    const fixture = await useFixture('site/releve.html');
    const before = await fixture.page.content();
    await collectSiteFeatures(fixture.page);
    expect(await fixture.page.content()).toBe(before);
  });
});
