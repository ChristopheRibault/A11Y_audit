import { describe, expect, it } from 'vitest';
import { useFixture } from '../../../test-support/browser/index.ts';
import { collectExcerpts } from './collect.ts';
import { extractPageExcerpts } from './extract.ts';
import { selectExcerpts } from './select.ts';
import type { Extracted, PageExcerpts } from './types.ts';

async function extract(path: string, options?: { maxPerFamily?: number }) {
  const fixture = await useFixture(`ai-extract/${path}`);
  const excerpts = await extractPageExcerpts(fixture.page, options);
  return { fixture, excerpts };
}

/** Extrait de l'élément désigné par ce sélecteur (`undefined` : non relevé). */
function at<T>(items: Extracted<T>[], selector: string): T | undefined {
  return items.find((item) => item.element.selectors.includes(selector))?.excerpt;
}

/** Tout ce qui peut partir vers le LLM : extraits des éléments et contexte de page. */
function sendable(excerpts: PageExcerpts): string {
  const { images, links, fields, page } = excerpts;
  return JSON.stringify({
    images: images.map((i) => [i.id, i.excerpt]),
    links: links.map((l) => [l.id, l.excerpt]),
    fields: fields.map((f) => [f.id, f.excerpt]),
    page,
  });
}

describe('extractPageExcerpts : images (1.3)', () => {
  it('alternative par alt, aria-label, aria-labelledby, title ; contexte et titre de section', async () => {
    const { excerpts } = await extract('images.html');
    const { images } = excerpts;
    expect(at(images, '#alt')).toEqual({
      kind: 'img',
      alternative: 'Façade de la mairie',
      fileName: 'mairie.jpg',
      context: 'Avant le texte après le texte.',
      heading: 'Nos services',
      link: null,
      caption: null,
    });
    expect(at(images, '#aria-label')?.alternative).toBe("Plan d'accès");
    expect(at(images, '#labelledby')?.alternative).toBe('Carte du quartier');
    expect(at(images, '#title-only')?.alternative).toBe("Horaires d'ouverture");
  });

  it('décoratives ou cachées : absentes', async () => {
    const { images } = (await extract('images.html')).excerpts;
    for (const selector of [
      '#empty',
      '#empty-title',
      '#presentation',
      '#aria-hidden',
      '#display-none',
    ]) {
      expect(at(images, selector), selector).toBeUndefined();
    }
  });

  it('image dans un lien, légende, nom de fichier décodé', async () => {
    const { images } = (await extract('images.html')).excerpts;
    expect(at(images, '#in-link')).toMatchObject({
      link: 'Accueil de la ville',
      fileName: 'logo bleu.png',
      heading: 'Accès',
    });
    expect(at(images, '#figure')?.caption).toBe('Naissances 2025');
  });

  it('input image, zone, image réactive, SVG, role=img, image data:', async () => {
    const { images } = (await extract('images.html')).excerpts;
    expect(at(images, '#input-image')).toMatchObject({
      kind: 'input-image',
      alternative: 'Valider la recherche',
    });
    expect(at(images, '#area')).toMatchObject({ kind: 'area', alternative: 'Quartier nord' });
    expect(at(images, '#map')).toMatchObject({ kind: 'img', alternative: 'Carte des quartiers' });
    expect(at(images, '#svg')).toMatchObject({
      kind: 'svg',
      alternative: 'Logo de la ville',
      fileName: null,
    });
    expect(at(images, '#role-img')).toMatchObject({
      kind: 'role-img',
      alternative: 'Note : 4 étoiles sur 5',
    });
    expect(at(images, '#data')).toMatchObject({ alternative: 'Pixel', fileName: null });
  });

  it('nom de fichier mal encodé : gardé tel quel', async () => {
    const { images } = (await extract('images.html')).excerpts;
    expect(at(images, '#bad-encoding')?.fileName).toBe('bad%E0%A4%A.png');
  });

  it('identifiants dans l’ordre du document ; preuve locale', async () => {
    const { images } = (await extract('images.html')).excerpts;
    expect(images[0]).toMatchObject({
      id: 'img-1',
      element: { selectors: ['#alt'], count: 1, html: expect.stringContaining('<img') as string },
    });
    expect(images.map((i) => i.id)).toEqual(images.map((_, index) => `img-${index + 1}`));
  });
});

describe('extractPageExcerpts : liens (6.1)', () => {
  it('intitulé, adresse sans chaîne de requête, contexte, titre de section', async () => {
    const { fixture, excerpts } = await extract('links.html');
    expect(at(excerpts.links, '#text')).toEqual({
      name: 'En savoir plus',
      href: new URL('/naissance', fixture.url).href,
      context: 'Déclarer une naissance. En savoir plus',
      heading: 'Naissance',
      tableHeaders: null,
    });
  });

  it('intitulé par alt d’image, aria-label, aria-labelledby ; role=link sans adresse', async () => {
    const { links } = (await extract('links.html')).excerpts;
    expect(at(links, '#img-alt')?.name).toBe('Accueil');
    expect(at(links, '#aria-label')?.name).toBe('Nous contacter');
    expect(at(links, '#labelledby')?.name).toBe('Plan du site');
    expect(at(links, '#role-link')).toMatchObject({ name: 'Mentions légales', href: '' });
  });

  it('sans intitulé, display:none ou inerte : absents ; masqué visuellement (sr-only) : présent', async () => {
    const { fixture, excerpts } = await extract('links.html');
    expect(at(excerpts.links, '#no-name')).toBeUndefined();
    expect(at(excerpts.links, '#display-none')).toBeUndefined();
    expect(at(excerpts.links, '#inert')).toBeUndefined();
    expect(at(excerpts.links, '#sr-only')).toMatchObject({
      name: 'Aller au contenu',
      href: `${fixture.url}#contenu`,
    });
  });

  it('lien en fin de long paragraphe : fenêtre de 200 caractères centrée sur le lien', async () => {
    const { links } = (await extract('links.html')).excerpts;
    const excerpt = at(links, '#end-of-paragraph');
    expect(excerpt?.context).toContain('Pour déclarer un décès, consultez la fiche pratique');
    expect(excerpt?.context.length).toBeLessThanOrEqual(200);
    expect(excerpt?.context.startsWith('…')).toBe(true);
    expect(excerpt?.heading).toBe('Décès');
  });

  it('lien en début de long paragraphe : fenêtre coupée à la fin seulement', async () => {
    const { links } = (await extract('links.html')).excerpts;
    const context = at(links, '#start-of-paragraph')?.context ?? '';
    expect(context.startsWith('Lire la suite du communiqué.')).toBe(true);
    expect(context).toHaveLength(200);
    expect(context.endsWith('…')).toBe(true);
  });

  it('lien répété : un élément, deux sélecteurs', async () => {
    const { links } = (await extract('links.html')).excerpts;
    const help = links.filter((l) => l.excerpt.name === 'Aide');
    expect(help).toHaveLength(1);
    expect(help[0]?.element.count).toBe(2);
    expect(help[0]?.element.selectors).toHaveLength(2);
  });

  it('lien dans un tableau : en-têtes de colonne et de ligne, ou attribut headers', async () => {
    const { links } = (await extract('links.html')).excerpts;
    const headers = at(links, '#in-table')?.tableHeaders ?? '';
    expect(headers).toContain('Formulaire');
    expect(headers).toContain('Mariage');
    expect(at(links, '#headers-attr')?.tableHeaders).toBe('PACS');
  });
});

describe('extractPageExcerpts : champs (11.2)', () => {
  it('label for : étiquette, étiquette visible, formulaire nommé, titre de section, requis', async () => {
    const { fields } = (await extract('fields.html')).excerpts;
    expect(at(fields, '#nom')).toEqual({
      control: 'input[text]',
      name: 'Nom',
      visibleLabel: 'Nom',
      placeholder: null,
      group: null,
      description: null,
      form: 'Formulaire de contact',
      heading: 'Nous écrire',
      required: true,
    });
  });

  it('label englobant, aria-label avec placeholder, aria-labelledby', async () => {
    const { fields } = (await extract('fields.html')).excerpts;
    expect(at(fields, '#wrapped')).toMatchObject({
      control: 'input[email]',
      name: 'Courriel',
      visibleLabel: 'Courriel',
      required: false,
    });
    expect(at(fields, '#aria-label')).toMatchObject({
      name: 'Téléphone',
      visibleLabel: null,
      placeholder: '06 00 00 00 00',
    });
    expect(at(fields, '#labelledby')).toMatchObject({ name: 'Ville', visibleLabel: null });
  });

  it('nom différent de l’étiquette visible ; description (y compris texte masqué cité)', async () => {
    const { fields } = (await extract('fields.html')).excerpts;
    expect(at(fields, '#mismatch')).toMatchObject({
      name: 'Date de naissance',
      visibleLabel: 'Date',
      description: 'Format JJ/MM/AAAA exemple 01/02/2000',
    });
  });

  it('groupe (legend), combobox, select, textarea', async () => {
    const { fields } = (await extract('fields.html')).excerpts;
    expect(at(fields, '#radio')).toMatchObject({
      control: 'input[radio]',
      name: 'Madame',
      group: 'Civilité',
    });
    expect(at(fields, '#combobox')).toMatchObject({ control: '[role=combobox]', name: 'Pays' });
    expect(at(fields, '#select')).toMatchObject({ control: 'select', name: 'Motif' });
    expect(at(fields, '#textarea')).toMatchObject({ control: 'textarea', name: 'Message' });
  });

  it('rôles de champ ; description par aria-description ; groupe radiogroup ; requis par aria-required', async () => {
    const { fields } = (await extract('fields.html')).excerpts;
    expect(
      fields.filter((f) => f.excerpt.name.startsWith('Rôle ')).map((f) => f.excerpt.control),
    ).toEqual([
      '[role=textbox]',
      '[role=listbox]',
      '[role=searchbox]',
      '[role=spinbutton]',
      '[role=slider]',
      '[role=checkbox]',
      '[role=switch]',
    ]);
    expect(at(fields, '#described-attr')?.description).toBe('Facultatif');
    expect(at(fields, '#pref')).toMatchObject({
      control: '[role=radio]',
      group: 'Préférence de contact',
    });
    expect(at(fields, '#combobox')?.required).toBe(true);
  });

  it('formulaire sans nom : titre qui le précède ; champ hors formulaire : null', async () => {
    const { fields } = (await extract('fields.html')).excerpts;
    expect(at(fields, '#anonymous-form')).toMatchObject({
      form: "Lettre d'information",
      heading: "Lettre d'information",
    });
    expect(at(fields, '#outside')).toMatchObject({ control: 'input[search]', form: null });
    expect(at(fields, '#poll')?.form).toBe('Votre avis');
  });

  it('hidden, submit, sans étiquette : absents', async () => {
    const { fields } = (await extract('fields.html')).excerpts;
    for (const selector of [
      '#hidden',
      '#submit',
      '#reset',
      '#button',
      '#image-button',
      '#no-label',
    ]) {
      expect(at(fields, selector), selector).toBeUndefined();
    }
  });
});

describe('extractPageExcerpts : contexte de la page (8.6)', () => {
  it('site, description, titre, langue, plan des titres ; adresse sans requête ni fragment', async () => {
    const { fixture, excerpts } = await extract('page-context.html?session=abc#haut');
    const url = new URL(fixture.url);
    expect(excerpts.page).toEqual({
      url: `${url.origin}${url.pathname}`,
      host: url.hostname,
      siteName: 'Ville de Exemple',
      description: "Démarches d'état civil en ligne",
      title: 'État civil - Ville de Exemple',
      lang: 'fr-FR',
      outline: [
        { level: 1, text: 'État civil' },
        { level: 2, text: 'Naissance' },
        { level: 3, text: 'Déclarer' },
        { level: 2, text: 'Décès' },
        { level: 3, text: 'Délais' },
        { level: 2, text: 'Section' },
      ],
      outlineTotal: 6,
    });
  });

  it('application-name sans og:site_name', async () => {
    const { excerpts } = await extract('application-name.html');
    expect(excerpts.page.siteName).toBe('Portail agents');
  });

  it('30 titres au plus, total gardé', async () => {
    const { excerpts } = await extract('many-headings.html');
    expect(excerpts.page.outline).toHaveLength(30);
    expect(excerpts.page.outlineTotal).toBe(41);
  });

  it('page nue : valeurs nulles, familles vides, aucun avertissement', async () => {
    const { excerpts } = await extract('bare.html');
    expect(excerpts).toMatchObject({
      images: [],
      links: [],
      fields: [],
      totals: { images: 0, links: 0, fields: 0 },
      warnings: [],
      page: { title: null, siteName: null, description: null, lang: null, outline: [] },
    });
  });
});

describe('extractPageExcerpts : portée', () => {
  it('racine fantôme ouverte relevée ; contenu des cadres non relevé, avertissement', async () => {
    const { excerpts } = await extract('shadow-frames.html');
    expect(excerpts.links.map((l) => l.excerpt)).toEqual([
      expect.objectContaining({ name: 'Lien du composant', heading: 'Composant' }),
      expect.objectContaining({ name: 'Lien après le titre fantôme', heading: 'Titre fantôme' }),
    ]);
    expect(excerpts.warnings).toContain('2 cadres : leur contenu n’est pas jugé.');
  });

  it('500 éléments au plus relevés par famille, total compté', async () => {
    const fixture = await useFixture('ai-extract/many-links.html');
    const raw = await collectExcerpts(fixture.page);
    expect(raw.links).toHaveLength(500);
    expect(raw.counts.links).toBe(510);
    const excerpts = selectExcerpts(raw);
    expect(excerpts.totals.links).toBe(510);
    expect(excerpts.warnings).toEqual(['Liens : 40 jugés sur 510 relevés (dédoublonnés : 500).']);
  });

  it('deux extractions de suite sur la même page : même résultat', async () => {
    const fixture = await useFixture('ai-extract/links.html');
    const first = await extractPageExcerpts(fixture.page);
    expect(await extractPageExcerpts(fixture.page)).toEqual(first);
  });

  it('maxPerFamily transmis à la sélection', async () => {
    const { excerpts } = await extract('links.html', { maxPerFamily: 2 });
    expect(excerpts.links).toHaveLength(2);
    expect(excerpts.warnings).toEqual([expect.stringMatching(/^Liens : 2 jugés sur \d+ relevés/)]);
  });
});

describe('extractPageExcerpts : confidentialité', () => {
  it('aucune source interdite dans ce qui peut partir, éléments voisins bien relevés', async () => {
    const fixture = await useFixture('ai-extract/privacy.html');
    await fixture.page.fill('#typed', 'SECRET-TYPED');
    const excerpts = await extractPageExcerpts(fixture.page);
    expect(sendable(excerpts)).not.toMatch(/SECRET/);
    expect(excerpts.links.map((l) => l.excerpt.name)).toEqual(['Mon compte']);
    expect(excerpts.fields.map((f) => f.excerpt.name)).toEqual([
      'Courriel',
      'Nom',
      'Mot de passe',
      'Ville',
      'Commune',
      'Pays',
      'Remarque',
      'Montant',
    ]);
    expect(excerpts.warnings).toEqual(['1 cadre : son contenu n’est pas jugé.']);
    expect(at(excerpts.images, '#image')).toMatchObject({
      alternative: 'Photo de profil',
      fileName: 'photo.png',
    });
  });
});
