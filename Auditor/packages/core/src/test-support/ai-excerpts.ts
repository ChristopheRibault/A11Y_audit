// Extraits d'exemple pour les tests des détecteurs IA (étape 3.4) : jamais utilisés en production.
import type {
  Extracted,
  FieldExcerpt,
  ImageExcerpt,
  LinkExcerpt,
  PageContext,
  PageExcerpts,
} from '../detectors/ai/extract/index.ts';

export function samplePage(overrides: Partial<PageContext> = {}): PageContext {
  return {
    url: 'https://mairie.example/demarches/etat-civil',
    host: 'mairie.example',
    siteName: 'Mairie d’Exemple',
    description: 'Démarches administratives de la commune.',
    title: 'État civil - Mairie d’Exemple',
    lang: 'fr',
    outline: [
      { level: 1, text: 'État civil' },
      { level: 2, text: 'Actualités' },
    ],
    outlineTotal: 2,
    ...overrides,
  };
}

type ElementOverrides = Partial<Extracted<unknown>['element']>;

function element(id: string, overrides: ElementOverrides = {}): Extracted<unknown>['element'] {
  return { selectors: [`#${id}`], html: `<x id="${id}">`, count: 1, ...overrides };
}

export function sampleImage(
  id: string,
  excerpt: Partial<ImageExcerpt> = {},
  el: ElementOverrides = {},
): Extracted<ImageExcerpt> {
  return {
    id,
    excerpt: {
      kind: 'img',
      alternative: 'Façade de la mairie',
      fileName: 'mairie.jpg',
      context: 'La mairie est ouverte du lundi au vendredi.',
      heading: 'Nous trouver',
      link: null,
      caption: null,
      ...excerpt,
    },
    element: element(id, el),
  };
}

export function sampleLink(
  id: string,
  excerpt: Partial<LinkExcerpt> = {},
  el: ElementOverrides = {},
): Extracted<LinkExcerpt> {
  return {
    id,
    excerpt: {
      name: 'Demander un acte de naissance',
      href: 'https://mairie.example/demarches/acte-naissance',
      context: 'Demander un acte de naissance en ligne.',
      heading: 'État civil',
      tableHeaders: null,
      ...excerpt,
    },
    element: element(id, el),
  };
}

export function sampleField(
  id: string,
  excerpt: Partial<FieldExcerpt> = {},
  el: ElementOverrides = {},
): Extracted<FieldExcerpt> {
  return {
    id,
    excerpt: {
      control: 'input[text]',
      name: 'Nom de naissance',
      visibleLabel: 'Nom de naissance',
      placeholder: null,
      group: 'Identité',
      description: null,
      form: 'Demande d’acte',
      heading: 'Formulaire',
      required: true,
      ...excerpt,
    },
    element: element(id, el),
  };
}

/** Extraits d'une page ; `totals` par défaut = somme des occurrences retenues (rien de non jugé). */
export function sampleExcerpts(overrides: Partial<PageExcerpts> = {}): PageExcerpts {
  const images = overrides.images ?? [];
  const links = overrides.links ?? [];
  const fields = overrides.fields ?? [];
  const occurrences = (items: Extracted<unknown>[]) =>
    items.reduce((sum, item) => sum + item.element.count, 0);
  return {
    images,
    links,
    fields,
    page: overrides.page ?? samplePage(),
    totals: overrides.totals ?? {
      images: occurrences(images),
      links: occurrences(links),
      fields: occurrences(fields),
    },
    warnings: overrides.warnings ?? [],
  };
}
