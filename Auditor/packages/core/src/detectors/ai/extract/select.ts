import { truncateExcerpt } from '../../excerpt.ts';
import type {
  Extracted,
  FieldExcerpt,
  ImageExcerpt,
  LinkExcerpt,
  PageContext,
  PageExcerpts,
  RawItem,
  RawPageExcerpts,
  SelectOptions,
} from './types.ts';

export const DEFAULT_MAX_PER_FAMILY = 40;
const MAX_SELECTORS = 10;

const TEXT = 200;
const SECTION = 120;
const FILE_NAME = 100;
const HREF = 150;

const cut = (text: string, length: number) => truncateExcerpt(text, length);
const cutOrNull = (text: string | null, length: number) =>
  text === null ? null : cut(text, length);

/** Adresse sans chaîne de requête ; `javascript:` réduit au schéma. */
export function withoutQuery(href: string): string {
  if (href.startsWith('javascript:')) return 'javascript:';
  const query = href.indexOf('?');
  if (query < 0) return href;
  const fragment = href.indexOf('#', query);
  return href.slice(0, query) + (fragment < 0 ? '' : href.slice(fragment));
}

/** Adresse de page : ni requête ni fragment. */
function pageUrl(url: string): string {
  const end = url.search(/[?#]/);
  return end < 0 ? url : url.slice(0, end);
}

interface Family<T> {
  prefix: string;
  /** Pluriel, et accord du participe (« jugés »/« jugées »). */
  label: string;
  feminine: boolean;
  /** Clé de dédoublonnage ; `undefined` : jamais dédoublonné. */
  key?: (excerpt: T) => string;
  trim: (excerpt: T) => T;
}

const IMAGES: Family<ImageExcerpt> = {
  prefix: 'img',
  label: 'Images',
  feminine: true,
  key: (e) => JSON.stringify([e.alternative, e.fileName, e.link]),
  trim: (e) => ({
    ...e,
    alternative: cut(e.alternative, TEXT),
    fileName: cutOrNull(e.fileName, FILE_NAME),
    context: cut(e.context, TEXT),
    heading: cutOrNull(e.heading, SECTION),
    link: cutOrNull(e.link, TEXT),
    caption: cutOrNull(e.caption, TEXT),
  }),
};

const LINKS: Family<LinkExcerpt> = {
  prefix: 'lnk',
  label: 'Liens',
  feminine: false,
  key: (e) => JSON.stringify([e.name, e.href, e.context]),
  trim: (e) => ({
    name: cut(e.name, TEXT),
    href: cut(e.href, HREF),
    context: cut(e.context, TEXT),
    heading: cutOrNull(e.heading, SECTION),
    tableHeaders: cutOrNull(e.tableHeaders, SECTION),
  }),
};

const FIELDS: Family<FieldExcerpt> = {
  prefix: 'fld',
  label: 'Champs',
  feminine: false,
  trim: (e) => ({
    ...e,
    name: cut(e.name, TEXT),
    visibleLabel: cutOrNull(e.visibleLabel, TEXT),
    placeholder: cutOrNull(e.placeholder, TEXT),
    group: cutOrNull(e.group, TEXT),
    description: cutOrNull(e.description, TEXT),
    form: cutOrNull(e.form, TEXT),
    heading: cutOrNull(e.heading, SECTION),
  }),
};

/** Regroupe les éléments identiques (ordre du premier gardé). */
function deduplicate<T>(items: RawItem<T>[], family: Family<T>): Extracted<T>[] {
  const groups = new Map<string, Extracted<T>>();
  const result: Extracted<T>[] = [];
  items.forEach((item, index) => {
    const key = family.key?.(item.excerpt) ?? `#${index}`;
    const known = groups.get(key);
    if (known) {
      known.element.count += 1;
      if (known.element.selectors.length < MAX_SELECTORS) {
        known.element.selectors.push(item.element.selector);
      }
      return;
    }
    const created: Extracted<T> = {
      id: '',
      excerpt: item.excerpt,
      element: { selectors: [item.element.selector], html: item.element.html, count: 1 },
    };
    groups.set(key, created);
    result.push(created);
  });
  return result;
}

function selectFamily<T>(
  items: RawItem<T>[],
  total: number,
  family: Family<T>,
  max: number,
  warnings: string[],
): Extracted<T>[] {
  const unique = deduplicate(items, family);
  if (unique.length > max) {
    const [judged, found] = family.feminine ? ['jugées', 'relevées'] : ['jugés', 'relevés'];
    const deduplicated = unique.length === total ? '' : ` (dédoublonnés : ${unique.length})`;
    warnings.push(`${family.label} : ${max} ${judged} sur ${total} ${found}${deduplicated}.`);
  }
  return unique.slice(0, max).map((item, index) => ({
    ...item,
    id: `${family.prefix}-${index + 1}`,
    excerpt: family.trim(item.excerpt),
  }));
}

function trimPage(page: PageContext): PageContext {
  return {
    ...page,
    url: pageUrl(page.url),
    siteName: cutOrNull(page.siteName, TEXT),
    description: cutOrNull(page.description, TEXT),
    title: cutOrNull(page.title, TEXT),
    outline: page.outline.map((entry) => ({ ...entry, text: cut(entry.text, SECTION) })),
  };
}

/**
 * Sélection pure du relevé : coupe des textes, adresses sans requête, dédoublonnage, limite par famille,
 * identifiants dans l'ordre du document.
 */
export function selectExcerpts(raw: RawPageExcerpts, options: SelectOptions = {}): PageExcerpts {
  const max = options.maxPerFamily ?? DEFAULT_MAX_PER_FAMILY;
  const warnings = [...raw.warnings];
  const links = raw.links.map((item) => ({
    ...item,
    excerpt: { ...item.excerpt, href: withoutQuery(item.excerpt.href) },
  }));
  return {
    images: selectFamily(raw.images, raw.counts.images, IMAGES, max, warnings),
    links: selectFamily(links, raw.counts.links, LINKS, max, warnings),
    fields: selectFamily(raw.fields, raw.counts.fields, FIELDS, max, warnings),
    page: trimPage(raw.page),
    totals: { ...raw.counts },
    warnings,
  };
}
