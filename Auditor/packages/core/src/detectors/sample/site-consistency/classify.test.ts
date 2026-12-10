import { describe, expect, it } from 'vitest';
import {
  POSITION_TOLERANCE_PX,
  classifyNavBlock,
  functionKey,
  linkOverlap,
  normalizeLabel,
} from './classify.ts';
import { MENU_LINKS, SITE, nav } from './site-features.fixture.ts';

describe('classifyNavBlock (spec 4.2 §5.1)', () => {
  it.each<[string, Parameters<typeof nav>[1], ReturnType<typeof classifyNavBlock>]>([
    ['tous les liens vers un fragment de la page : évitement', { fragment: true }, 'skip'],
    ['nom « Fil d’Ariane »', { name: 'Fil d’Ariane', links: [`${SITE}/`] }, 'breadcrumb'],
    ['nom « Vous êtes ici »', { name: 'Vous êtes ici :' }, 'breadcrumb'],
    ['nom « Breadcrumb », casse ignorée', { name: 'BREADCRUMB' }, 'breadcrumb'],
    [
      'fil d’Ariane dans le pied de page : fil d’Ariane',
      { name: "Fil d'Ariane", region: 'footer' },
      'breadcrumb',
    ],
    ['dans le pied de page : pied de page', { region: 'footer' }, 'footer'],
    ['3 liens ou plus ailleurs : menu', { links: MENU_LINKS.slice(0, 3) }, 'menu'],
    ['menu caché : toujours un menu', { visible: false }, 'menu'],
    ['2 liens : autre', { links: MENU_LINKS.slice(0, 2) }, 'other'],
    ['aucun lien : autre (pas un évitement)', { links: [], fragment: true }, 'other'],
  ])('%s', (_, options, expected) => {
    expect(classifyNavBlock(nav('#bloc', options))).toBe(expected);
  });
});

describe('functionKey (spec 4.2 §5.4)', () => {
  it.each<[string, { type?: string; name?: string; autocomplete?: string }, string | null]>([
    ['autocomplete', { autocomplete: 'email' }, 'autocomplete:email'],
    ['autocomplete en majuscules et espaces', { autocomplete: '  Email ' }, 'autocomplete:email'],
    [
      'autocomplete avec section, livraison : gardés',
      { autocomplete: 'section-a shipping street-address' },
      'autocomplete:section-a shipping street-address',
    ],
    ['autocomplete « on » : type', { autocomplete: 'on', type: 'email' }, 'type:email'],
    ['autocomplete « off » : name', { autocomplete: 'off', name: 'nom' }, 'name:nom'],
    ['type search', { type: 'search' }, 'type:search'],
    ['type email', { type: 'email', name: 'mail' }, 'type:email'],
    ['type tel', { type: 'tel' }, 'type:tel'],
    ['type url', { type: 'url' }, 'type:url'],
    ['type password', { type: 'password' }, 'type:password'],
    ['name, minuscules', { type: 'text', name: 'Prenom' }, 'name:prenom'],
    ['name avec indice', { type: 'text', name: 'adresse[0]' }, 'name:adresse'],
    ['name avec chiffres finaux', { type: 'text', name: 'telephone2' }, 'name:telephone'],
    ['select avec name', { type: 'select', name: 'pays' }, 'name:pays'],
    ['ni autocomplete, ni type parlant, ni name : ignoré', { type: 'text' }, null],
    ['name fait d’un indice seul : ignoré', { type: 'text', name: '[0]' }, null],
  ])('%s', (_, options, expected) => {
    expect(
      functionKey({
        type: options.type ?? 'text',
        name: options.name ?? '',
        autocomplete: options.autocomplete ?? '',
      }),
    ).toBe(expected);
  });
});

describe('normalizeLabel (spec 4.2 §9)', () => {
  it.each([
    ['Courriel *', 'courriel'],
    ['Courriel*', 'courriel'],
    ['Nom (obligatoire) :', 'nom'],
    ['Nom obligatoire', 'nom'],
    ['Ville (requis)', 'ville'],
    ['Téléphone.', 'téléphone'],
    ['  Adresse   électronique  ', 'adresse électronique'],
    ['E-mail', 'e-mail'],
  ])('« %s » → « %s »', (label, expected) => {
    expect(normalizeLabel(label)).toBe(expected);
  });
});

describe('linkOverlap', () => {
  it('liens communs / liens de l’un ou l’autre', () => {
    const [a = '', b = '', c = '', d = ''] = MENU_LINKS;
    expect(linkOverlap(nav('#a', { links: [a, b, c] }), nav('#b', { links: [a, b, d] }))).toBe(0.5);
  });

  it('mêmes liens, dans un autre ordre ou en double : 1', () => {
    const [a = '', b = ''] = MENU_LINKS;
    expect(linkOverlap(nav('#a', { links: [a, b] }), nav('#b', { links: [b, a, a] }))).toBe(1);
  });

  it('deux blocs sans lien : 0', () => {
    expect(linkOverlap(nav('#a', { links: [] }), nav('#b', { links: [] }))).toBe(0);
  });
});

describe('tolérance de position', () => {
  it('16 px', () => {
    expect(POSITION_TOLERANCE_PX).toBe(16);
  });
});
