import axe from 'axe-core';
import type { Page } from 'playwright-core';
import { installFocusToolIn, type FocusTool } from '../../dynamic/focus-tool.ts';

/** Région de l'élément : repère ARIA ou élément HTML englobant le plus proche (lui-même exclu). */
export type Region = 'header' | 'nav' | 'main' | 'aside' | 'footer' | 'none';

/** Rectangle en coordonnées du document, arrondi au pixel. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Ce que tout élément relevé porte (spec 4.2 §5). */
export interface Located {
  selector: string;
  /** Rang dans l'ordre du document, commun à tous les éléments relevés de la page. */
  order: number;
  region: Region;
  rect: Box;
  visible: boolean;
}

export interface NavLink {
  name: string;
  /** Adresse absolue normalisée : origine et chemin, sans requête ni fragment. */
  href: string;
  /** Le lien vise un fragment de la page elle-même (lien d'évitement). */
  fragment: boolean;
}

/** Bloc `nav` ou `[role=navigation]`. */
export interface NavBlock extends Located {
  /** Nom accessible (`aria-label`, `aria-labelledby`), vide sinon. */
  name: string;
  links: NavLink[];
}

/** Nature d'un accès : champ présent, ou bouton ou lien qui y mène. */
export type AccessKind = 'field' | 'button' | 'link';

export interface Access extends Located {
  kind: AccessKind;
  name: string;
}

/** Champ de formulaire visible. Sa valeur n'est jamais lue. */
export interface FormField extends Located {
  /** Nom accessible. */
  label: string;
  /** Type de l'`input`, ou `select`, `textarea`. */
  type: string;
  /** Attribut `name`, vide s'il est absent. */
  name: string;
  /** Attribut `autocomplete`, vide s'il est absent. */
  autocomplete: string;
}

export interface SiteFeatures {
  navBlocks: NavBlock[];
  /** Accès au moteur de recherche retenu (le premier), ou `null`. */
  search: Access | null;
  /** Accès au plan du site retenu (le premier), ou `null`. */
  sitemap: Access | null;
  fields: FormField[];
  warnings: string[];
}

/** Indices d'un fil d'Ariane dans le nom d'un bloc de navigation. */
export const BREADCRUMB_NAME_PATTERN = /fil d['’]ariane|vous [êe]tes ici|breadcrumb/i;
/** Indices de la recherche dans un nom accessible ou un attribut `name`. */
export const SEARCH_NAME_PATTERN = /recherch|search/i;
/** Attributs `name` usuels d'un champ de recherche. */
export const SEARCH_FIELD_NAMES = ['q', 's', 'query', 'search', 'recherche', 'rechercher'] as const;
/** Indices du plan du site dans un intitulé. */
export const SITEMAP_NAME_PATTERN = /plan d[eu] site|site ?map/i;
/** Indice du plan du site dans le chemin d'une adresse (hors fichier `sitemap.xml`). */
export const SITEMAP_PATH_PATTERN = /plan-du-site|plan-de-site|sitemap(?!\.xml)/i;

/** Plafonds du relevé (spec 4.2 §5). */
export const MAX_NAV_BLOCKS = 30;
export const MAX_LINKS_PER_BLOCK = 100;
export const MAX_FIELDS = 200;

export interface CollectSiteOptions {
  maxNavBlocks?: number;
  maxLinksPerBlock?: number;
  maxFields?: number;
}

interface CollectSettings {
  maxNavBlocks: number;
  maxLinksPerBlock: number;
  maxFields: number;
  searchName: string;
  searchFieldNames: readonly string[];
  sitemapName: string;
  sitemapPath: string;
}

/**
 * Relevé dans la page (autonome : fonctions fléchées seulement, aucune référence extérieure).
 * Nom accessible par axe-core (`window.axe`, déjà injecté) ; sélecteurs par l'outil de page commun.
 */
const collectInPage = (settings: CollectSettings): SiteFeatures => {
  const { axe: axeApi, __a11yFocus: tool } = window as unknown as {
    axe: typeof axe;
    __a11yFocus: FocusTool;
  };
  const warnings: string[] = [];
  const clean = (text: string | null | undefined): string =>
    (text ?? '').replace(/\s+/g, ' ').trim();
  const nameOf = (el: Element): string => clean(axeApi.commons.text.accessibleText(el));
  const elementsOf = (root: Document | ShadowRoot): Element[] =>
    Array.from(root.querySelectorAll('*')).flatMap((el) =>
      el.shadowRoot === null ? [el] : [el, ...elementsOf(el.shadowRoot)],
    );
  const all = elementsOf(document);
  const orders = new Map(all.map((el, index) => [el, index]));
  const parentOf = (el: Element): Element | null => {
    if (el.parentElement) return el.parentElement;
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };

  // --- Région ------------------------------------------------------------------------------
  const roleRegions: Record<string, Region> = {
    banner: 'header',
    navigation: 'nav',
    main: 'main',
    complementary: 'aside',
    contentinfo: 'footer',
  };
  const tagRegions: Record<string, Region> = {
    header: 'header',
    nav: 'nav',
    main: 'main',
    aside: 'aside',
    footer: 'footer',
  };
  const ownRegion = (el: Element): Region | undefined =>
    roleRegions[el.getAttribute('role') ?? ''] ?? tagRegions[el.localName];
  const regionOf = (el: Element): Region => {
    for (let node = parentOf(el); node; node = parentOf(node)) {
      const region = ownRegion(node);
      if (region !== undefined) return region;
    }
    return 'none';
  };

  const located = (el: Element): Located => {
    const visible = el.checkVisibility({ visibilityProperty: true });
    const box = el.getBoundingClientRect();
    return {
      selector: tool.describe(el).selector,
      order: orders.get(el) ?? -1,
      region: regionOf(el),
      rect: {
        x: Math.round(box.left + window.scrollX),
        y: Math.round(box.top + window.scrollY),
        width: Math.round(box.width),
        height: Math.round(box.height),
      },
      visible,
    };
  };

  // --- Blocs de navigation -----------------------------------------------------------------
  const authorName = (el: Element): string => {
    const ids = clean(el.getAttribute('aria-labelledby'));
    if (ids !== '') {
      const root = el.getRootNode() as Document | ShadowRoot;
      return clean(
        ids
          .split(' ')
          .map((id) => root.getElementById(id)?.textContent ?? '')
          .join(' '),
      );
    }
    return clean(el.getAttribute('aria-label'));
  };
  const here = `${location.origin}${location.pathname}${location.search}`;
  const isLink = (el: Element): el is HTMLAnchorElement | HTMLAreaElement =>
    (el instanceof HTMLAnchorElement || el instanceof HTMLAreaElement) && el.hasAttribute('href');
  const toLink = (el: HTMLAnchorElement | HTMLAreaElement): NavLink => {
    const url = new URL(el.href);
    return {
      name: nameOf(el),
      href: `${url.origin}${url.pathname}`,
      fragment: url.hash !== '' && `${url.origin}${url.pathname}${url.search}` === here,
    };
  };
  const navElements = all.filter(
    (el) => el.localName === 'nav' || el.getAttribute('role') === 'navigation',
  );
  if (navElements.length > settings.maxNavBlocks) {
    warnings.push(
      `Relevé limité à ${settings.maxNavBlocks} blocs de navigation (${navElements.length} dans la page).`,
    );
  }
  const navBlocks = navElements.slice(0, settings.maxNavBlocks).map((el): NavBlock => {
    const place = located(el);
    const links = elementsOf(el as unknown as ShadowRoot).filter(isLink);
    if (links.length > settings.maxLinksPerBlock) {
      warnings.push(
        `Relevé limité à ${settings.maxLinksPerBlock} liens par bloc de navigation (${place.selector} : ${links.length} liens).`,
      );
    }
    return {
      ...place,
      name: authorName(el),
      links: links.slice(0, settings.maxLinksPerBlock).map(toLink),
    };
  });

  // --- Accès à la recherche et au plan du site ------------------------------------------------
  const searchName = new RegExp(settings.searchName, 'i');
  const isSearchField = (el: Element): boolean => {
    if (!(el instanceof HTMLInputElement)) return false;
    if (el.type === 'search') return true;
    if (el.type !== 'text') return false;
    return (
      el.closest('[role="search"], search') !== null ||
      settings.searchFieldNames.includes(el.name.toLowerCase()) ||
      searchName.test(el.name) ||
      searchName.test(nameOf(el))
    );
  };
  const isControl = (el: Element): boolean =>
    el instanceof HTMLButtonElement ||
    el.getAttribute('role') === 'button' ||
    (el instanceof HTMLInputElement && ['button', 'submit'].includes(el.type));
  const kindOf = (el: Element): AccessKind => (isLink(el) ? 'link' : 'button');
  const access = (el: Element | undefined, kind?: AccessKind): Access | null =>
    el === undefined ? null : { ...located(el), kind: kind ?? kindOf(el), name: nameOf(el) };

  const searchField = all.find(isSearchField);
  const search =
    searchField === undefined
      ? access(all.find((el) => (isControl(el) || isLink(el)) && searchName.test(nameOf(el))))
      : access(searchField, 'field');

  const sitemapName = new RegExp(settings.sitemapName, 'i');
  const sitemapPath = new RegExp(settings.sitemapPath, 'i');
  const isSitemapAccess = (el: Element): boolean => {
    if (isLink(el)) {
      const path = new URL(el.href).pathname;
      if (path.toLowerCase().endsWith('.xml')) return false;
      return sitemapName.test(nameOf(el)) || sitemapPath.test(path);
    }
    return isControl(el) && sitemapName.test(nameOf(el));
  };
  const sitemap = access(all.find(isSitemapAccess));

  // --- Champs -----------------------------------------------------------------------------
  const ignoredTypes = ['hidden', 'submit', 'reset', 'button', 'image'];
  const fieldElements = all.filter(
    (el) =>
      ((el instanceof HTMLInputElement && !ignoredTypes.includes(el.type)) ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement) &&
      el.checkVisibility({ visibilityProperty: true }),
  );
  if (fieldElements.length > settings.maxFields) {
    warnings.push(
      `Relevé limité à ${settings.maxFields} champs (${fieldElements.length} dans la page).`,
    );
  }
  const fields = fieldElements.slice(0, settings.maxFields).map((el): FormField => ({
    ...located(el),
    label: nameOf(el),
    type: el instanceof HTMLInputElement ? el.type : el.localName,
    name: el.getAttribute('name') ?? '',
    autocomplete: el.getAttribute('autocomplete') ?? '',
  }));

  return { navBlocks, search, sitemap, fields, warnings };
};

export interface CollectSiteOptions {
  maxNavBlocks?: number;
  maxLinksPerBlock?: number;
  maxFields?: number;
}

/**
 * Relevé dans la page (spec 4.2 §5) : document et racines fantômes ouvertes, sans les cadres.
 * Injecte axe-core (nom accessible) et l'outil de page commun (sélecteurs) ; axe-core est retiré après.
 */
export async function collectSiteFeatures(
  page: Page,
  options: CollectSiteOptions = {},
): Promise<SiteFeatures> {
  await page.evaluate(axe.source);
  await installFocusToolIn(page);
  await page.evaluate(() => {
    (window as unknown as { axe: typeof axe }).axe.setup(document);
  });
  try {
    return await page.evaluate(collectInPage, {
      maxNavBlocks: options.maxNavBlocks ?? MAX_NAV_BLOCKS,
      maxLinksPerBlock: options.maxLinksPerBlock ?? MAX_LINKS_PER_BLOCK,
      maxFields: options.maxFields ?? MAX_FIELDS,
      searchName: SEARCH_NAME_PATTERN.source,
      searchFieldNames: SEARCH_FIELD_NAMES,
      sitemapName: SITEMAP_NAME_PATTERN.source,
      sitemapPath: SITEMAP_PATH_PATTERN.source,
    });
  } finally {
    await page.evaluate(() => {
      (window as unknown as { axe: typeof axe }).axe.teardown();
    });
  }
}
