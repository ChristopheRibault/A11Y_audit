import { describe, expect, it } from 'vitest';
import { selectExcerpts } from './select.ts';
import type {
  FieldExcerpt,
  ImageExcerpt,
  LinkExcerpt,
  PageContext,
  RawItem,
  RawPageExcerpts,
} from './types.ts';

const PAGE: PageContext = {
  url: 'https://www.ville.fr/services/etat-civil?session=abc#contenu',
  host: 'www.ville.fr',
  siteName: 'Ville de Exemple',
  description: 'Démarches d’état civil',
  title: 'État civil - Ville de Exemple',
  lang: 'fr',
  outline: [{ level: 1, text: 'État civil' }],
  outlineTotal: 1,
};

function raw(partial: Partial<RawPageExcerpts> = {}): RawPageExcerpts {
  const images = partial.images ?? [];
  const links = partial.links ?? [];
  const fields = partial.fields ?? [];
  return {
    images,
    links,
    fields,
    page: PAGE,
    counts: { images: images.length, links: links.length, fields: fields.length },
    warnings: [],
    ...partial,
  };
}

let n = 0;
function item<T>(excerpt: T): RawItem<T> {
  n += 1;
  return { excerpt, element: { selector: `#e${n}`, html: `<x id="e${n}">` } };
}

function link(partial: Partial<LinkExcerpt> = {}): RawItem<LinkExcerpt> {
  return item({
    name: 'En savoir plus',
    href: 'https://www.ville.fr/naissance',
    context: 'Déclarer une naissance. En savoir plus',
    heading: 'Naissance',
    tableHeaders: null,
    ...partial,
  });
}

function image(partial: Partial<ImageExcerpt> = {}): RawItem<ImageExcerpt> {
  return item({
    kind: 'img',
    alternative: 'Logo de la ville',
    fileName: 'logo.png',
    context: '',
    heading: null,
    link: 'Accueil',
    caption: null,
    ...partial,
  });
}

function field(partial: Partial<FieldExcerpt> = {}): RawItem<FieldExcerpt> {
  return item({
    control: 'input[email]',
    name: 'Courriel',
    visibleLabel: 'Courriel',
    placeholder: null,
    group: null,
    description: null,
    form: 'Contact',
    heading: 'Nous écrire',
    required: true,
    ...partial,
  });
}

const long = (length: number) => 'a'.repeat(length);

describe('selectExcerpts : coupe des textes', () => {
  it('intitulé, contexte, adresse : 200, 200 et 150 caractères ; titre de section 120', () => {
    const { links } = selectExcerpts(
      raw({
        links: [
          link({
            name: long(300),
            context: long(300),
            href: `https://a.fr/${long(300)}`,
            heading: long(300),
            tableHeaders: long(300),
          }),
        ],
      }),
    );
    const excerpt = links[0]?.excerpt;
    expect(excerpt?.name).toHaveLength(200);
    expect(excerpt?.name.endsWith('…')).toBe(true);
    expect(excerpt?.context).toHaveLength(200);
    expect(excerpt?.href).toHaveLength(150);
    expect(excerpt?.heading).toHaveLength(120);
    expect(excerpt?.tableHeaders).toHaveLength(120);
  });

  it('image : alternative 200, nom de fichier 100, légende 200', () => {
    const { images } = selectExcerpts(
      raw({
        images: [
          image({ alternative: long(300), fileName: `${long(300)}.png`, caption: long(300) }),
        ],
      }),
    );
    expect(images[0]?.excerpt.alternative).toHaveLength(200);
    expect(images[0]?.excerpt.fileName).toHaveLength(100);
    expect(images[0]?.excerpt.caption).toHaveLength(200);
  });

  it('champ : étiquette, étiquette visible, description 200', () => {
    const { fields } = selectExcerpts(
      raw({
        fields: [field({ name: long(300), visibleLabel: long(300), description: long(300) })],
      }),
    );
    expect(fields[0]?.excerpt.name).toHaveLength(200);
    expect(fields[0]?.excerpt.visibleLabel).toHaveLength(200);
    expect(fields[0]?.excerpt.description).toHaveLength(200);
  });

  it('page : titre, nom du site, description 200 ; éléments du plan 120', () => {
    const { page } = selectExcerpts(
      raw({
        page: {
          ...PAGE,
          title: long(300),
          siteName: long(300),
          description: long(300),
          outline: [{ level: 2, text: long(300) }],
        },
      }),
    );
    expect(page.title).toHaveLength(200);
    expect(page.siteName).toHaveLength(200);
    expect(page.description).toHaveLength(200);
    expect(page.outline[0]?.text).toHaveLength(120);
  });

  it('valeurs null gardées', () => {
    const { links, page } = selectExcerpts(
      raw({ links: [link({ heading: null })], page: { ...PAGE, title: null, siteName: null } }),
    );
    expect(links[0]?.excerpt.heading).toBeNull();
    expect([page.title, page.siteName]).toEqual([null, null]);
  });
});

describe('selectExcerpts : adresses', () => {
  it.each([
    ['https://a.fr/p?x=1#ancre', 'https://a.fr/p#ancre'],
    ['https://a.fr/p?token=abc', 'https://a.fr/p'],
    ['https://a.fr/p', 'https://a.fr/p'],
    ['javascript:void(0)', 'javascript:'],
    ['mailto:contact@ville.fr?subject=Bonjour', 'mailto:contact@ville.fr'],
    ['tel:+33102030405', 'tel:+33102030405'],
  ])('lien %s → %s', (href, expected) => {
    expect(selectExcerpts(raw({ links: [link({ href })] })).links[0]?.excerpt.href).toBe(expected);
  });

  it('page : ni chaîne de requête ni fragment', () => {
    expect(selectExcerpts(raw()).page.url).toBe('https://www.ville.fr/services/etat-civil');
  });
});

describe('selectExcerpts : dédoublonnage', () => {
  it('liens identiques (intitulé, adresse, contexte) : un élément, count, sélecteurs', () => {
    const copies = [link(), link(), link()];
    const { links } = selectExcerpts(raw({ links: copies }));
    expect(links).toHaveLength(1);
    expect(links[0]?.element).toEqual({
      selectors: copies.map((c) => c.element.selector),
      html: copies[0]?.element.html,
      count: 3,
    });
  });

  it('même intitulé et adresse, contexte différent : deux éléments', () => {
    const { links } = selectExcerpts(
      raw({ links: [link(), link({ context: 'Déclarer un décès. En savoir plus' })] }),
    );
    expect(links).toHaveLength(2);
  });

  it('adresses qui ne diffèrent que par la chaîne de requête : identiques', () => {
    const { links } = selectExcerpts(
      raw({
        links: [link({ href: 'https://a.fr/p?utm=1' }), link({ href: 'https://a.fr/p?utm=2' })],
      }),
    );
    expect(links).toHaveLength(1);
  });

  it('10 sélecteurs au plus, count exact', () => {
    const { links } = selectExcerpts(raw({ links: Array.from({ length: 15 }, () => link()) }));
    expect(links[0]?.element.selectors).toHaveLength(10);
    expect(links[0]?.element.count).toBe(15);
  });

  it('images identiques (alternative, fichier, lien) : une ; lien différent : deux', () => {
    expect(selectExcerpts(raw({ images: [image(), image()] })).images).toHaveLength(1);
    expect(
      selectExcerpts(raw({ images: [image(), image({ link: 'Plan du site' })] })).images,
    ).toHaveLength(2);
  });

  it('champs jamais dédoublonnés', () => {
    expect(selectExcerpts(raw({ fields: [field(), field()] })).fields).toHaveLength(2);
  });
});

describe('selectExcerpts : limite et identifiants', () => {
  it('identifiants dans l’ordre du document, par famille', () => {
    const result = selectExcerpts(
      raw({
        images: [image({ alternative: 'A' }), image({ alternative: 'B' })],
        links: [link({ name: 'A' }), link({ name: 'B' })],
        fields: [field()],
      }),
    );
    expect(result.images.map((i) => [i.id, i.excerpt.alternative])).toEqual([
      ['img-1', 'A'],
      ['img-2', 'B'],
    ]);
    expect(result.links.map((l) => l.id)).toEqual(['lnk-1', 'lnk-2']);
    expect(result.fields.map((f) => f.id)).toEqual(['fld-1']);
  });

  it('40 par famille par défaut, les premiers ; avertissement avec relevés et dédoublonnés', () => {
    const links = [
      ...Array.from({ length: 50 }, (_, i) => link({ name: `Lien ${i}` })),
      link({ name: 'Lien 0' }),
    ];
    const result = selectExcerpts(raw({ links, counts: { images: 0, links: 312, fields: 0 } }));
    expect(result.links).toHaveLength(40);
    expect(result.links[39]?.excerpt.name).toBe('Lien 39');
    expect(result.totals).toEqual({ images: 0, links: 312, fields: 0 });
    expect(result.warnings).toEqual(['Liens : 40 jugés sur 312 relevés (dédoublonnés : 50).']);
  });

  it('champs au-delà de la limite : avertissement sans dédoublonnage', () => {
    const fields = Array.from({ length: 45 }, () => field());
    expect(selectExcerpts(raw({ fields })).warnings).toEqual(['Champs : 40 jugés sur 45 relevés.']);
  });

  it('maxPerFamily', () => {
    const images = [image({ alternative: 'A' }), image({ alternative: 'B' })];
    const result = selectExcerpts(raw({ images }), { maxPerFamily: 1 });
    expect(result.images).toHaveLength(1);
    expect(result.warnings).toEqual(['Images : 1 jugées sur 2 relevées.']);
  });

  it('avertissements du relevé gardés en tête', () => {
    const result = selectExcerpts(raw({ warnings: ['2 cadres : leur contenu n’est pas jugé.'] }));
    expect(result.warnings).toEqual(['2 cadres : leur contenu n’est pas jugé.']);
  });

  it('page vide : familles vides, contexte de page seul', () => {
    expect(selectExcerpts(raw())).toMatchObject({
      images: [],
      links: [],
      fields: [],
      totals: { images: 0, links: 0, fields: 0 },
      warnings: [],
      page: { title: 'État civil - Ville de Exemple', host: 'www.ville.fr' },
    });
  });
});
