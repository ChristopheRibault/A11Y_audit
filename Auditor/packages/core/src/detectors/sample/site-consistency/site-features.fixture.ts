/**
 * Relevés fabriqués pour les tests des analyses (spec 4.2) : une page « type » dont on change
 * seulement ce que le test examine.
 */
import type { PageType } from '../../../sample/plan.ts';
import type { SamplePageData } from '../../../sample/sample-detector.ts';
import type { Access, Box, FormField, NavBlock, Region, SiteFeatures } from './features.ts';

export const SITE = 'https://exemple.fr';
export const MENU_LINKS = ['/actualites', '/services', '/contact', '/a-propos'].map(
  (path) => `${SITE}${path}`,
);

export function box(x: number, y: number, width = 1000, height = 40): Box {
  return { x, y, width, height };
}

interface LocatedOptions {
  order?: number;
  region?: Region;
  rect?: Box;
  visible?: boolean;
}

export function nav(
  selector: string,
  options: LocatedOptions & { name?: string; links?: string[]; fragment?: boolean } = {},
): NavBlock {
  return {
    selector,
    order: options.order ?? 10,
    region: options.region ?? 'header',
    rect: options.rect ?? box(0, 60, 1280, 40),
    visible: options.visible ?? true,
    name: options.name ?? '',
    links: (options.links ?? MENU_LINKS).map((href) => ({
      name: href,
      href,
      fragment: options.fragment ?? false,
    })),
  };
}

export function access(
  selector: string,
  kind: Access['kind'],
  options: LocatedOptions & { name?: string } = {},
): Access {
  return {
    selector,
    kind,
    name: options.name ?? selector,
    order: options.order ?? 5,
    region: options.region ?? 'header',
    rect: options.rect ?? box(1000, 10, 200, 30),
    visible: options.visible ?? true,
  };
}

export function field(
  selector: string,
  label: string,
  options: LocatedOptions & { type?: string; name?: string; autocomplete?: string } = {},
): FormField {
  return {
    selector,
    label,
    type: options.type ?? 'text',
    name: options.name ?? '',
    autocomplete: options.autocomplete ?? '',
    order: options.order ?? 30,
    region: options.region ?? 'main',
    rect: options.rect ?? box(20, 400, 300, 30),
    visible: options.visible ?? true,
  };
}

/** Menu principal, recherche et plan du site dans l'en-tête, fil d'Ariane en haut du contenu. */
export const MAIN_MENU = nav('#menu', { name: 'Menu principal', order: 10 });
export const BREADCRUMB = nav('#ariane', {
  name: "Fil d'Ariane",
  order: 20,
  region: 'main',
  rect: box(20, 140, 600, 20),
  links: [`${SITE}/`],
});
export const SEARCH = access('#q', 'field', { name: 'Rechercher', order: 5 });
export const SITEMAP = access('#plan', 'link', {
  name: 'Plan du site',
  order: 3,
  rect: box(20, 10, 100, 20),
});

export function features(overrides: Partial<SiteFeatures> = {}): SiteFeatures {
  return {
    navBlocks: [MAIN_MENU, BREADCRUMB],
    search: SEARCH,
    sitemap: SITEMAP,
    fields: [],
    warnings: [],
    ...overrides,
  };
}

export function pageData(
  id: string,
  data: SiteFeatures = features(),
  options: { type?: PageType; group?: string } = {},
): SamplePageData<SiteFeatures> {
  return {
    id,
    url: `${SITE}/${id}`,
    ...(options.type === undefined ? {} : { type: options.type }),
    group: options.group ?? 'site',
    data,
  };
}
