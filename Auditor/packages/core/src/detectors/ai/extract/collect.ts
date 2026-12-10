import axe from 'axe-core';
import type { Page } from 'playwright-core';
import { installFocusToolIn, type FocusTool } from '../../dynamic/focus-tool.ts';
import type {
  FieldExcerpt,
  ImageExcerpt,
  LinkExcerpt,
  PageContext,
  RawItem,
  RawPageExcerpts,
} from './types.ts';

/** Borne du relevé dans la page, par famille. */
export const MAX_COLLECTED_PER_FAMILY = 500;
const HTML_LENGTH = 200;
const CONTEXT_LENGTH = 200;
const OUTLINE_LENGTH = 30;

interface CollectSettings {
  maxItems: number;
  htmlLength: number;
  contextLength: number;
  outlineLength: number;
}

/**
 * Relevé dans la page (autonome : fonctions fléchées seulement, aucune référence extérieure).
 * Nom accessible par axe-core (`window.axe`, déjà injecté) ; sélecteurs par l'outil de page commun.
 */
const collectInPage = (settings: CollectSettings): RawPageExcerpts => {
  const { axe: axeApi, __a11yFocus: tool } = window as unknown as {
    axe: typeof axe;
    __a11yFocus: FocusTool;
  };
  const clean = (text: string | null | undefined): string =>
    (text ?? '').replace(/\s+/g, ' ').trim();
  const orNull = (text: string): string | null => (text === '' ? null : text);

  // --- Exposition aux technologies d'assistance ---------------------------------------------
  const parentOf = (node: Node): Element | null => {
    if (node.parentElement) return node.parentElement;
    const root = node.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  const hiddenByAncestor = (el: Element): boolean => {
    for (let node: Element | null = el; node; node = parentOf(node)) {
      if (node.getAttribute('aria-hidden') === 'true' || node.hasAttribute('inert')) return true;
    }
    return false;
  };
  const exposedCache = new Map<Element, boolean>();
  const isExposed = (el: Element): boolean => {
    const known = exposedCache.get(el);
    if (known !== undefined) return known;
    let rendered: boolean;
    if (el instanceof HTMLAreaElement) {
      const map = el.closest('map');
      const image =
        map === null ? null : document.querySelector(`img[usemap="#${CSS.escape(map.name)}"]`);
      rendered = image !== null && image.checkVisibility({ visibilityProperty: true });
    } else {
      rendered = el.checkVisibility({ visibilityProperty: true });
    }
    const exposed = rendered && !hiddenByAncestor(el);
    exposedCache.set(el, exposed);
    return exposed;
  };

  // --- Texte exposé -------------------------------------------------------------------------
  // Valeur par défaut d'une zone de texte : jamais relevée. Les options d'une liste ne sont pas rendues,
  // scripts et styles non plus : leur texte est écarté par `isExposed`.
  const SKIPPED = new Set(['textarea']);
  /** Texte exposé sous `root`, espaces réduits, avec la position de début et de fin de `target`. */
  const exposedText = (
    root: Node,
    target?: Element,
  ): { text: string; start: number; end: number } => {
    let text = '';
    let start = -1;
    let end = -1;
    const append = (piece: string) => {
      const normalized = piece.replace(/\s+/g, ' ');
      text += text.endsWith(' ') && normalized.startsWith(' ') ? normalized.slice(1) : normalized;
    };
    const visit = (node: Node) => {
      if (node === target) start = text.length;
      if (node instanceof Text) {
        const parent = node.parentElement;
        if (parent && isExposed(parent)) append(node.data);
      } else if (!(node instanceof Element && SKIPPED.has(node.localName))) {
        if (node instanceof Element && node.shadowRoot) visit(node.shadowRoot);
        for (const child of Array.from(node.childNodes)) visit(child);
      }
      if (node === target) end = text.length;
    };
    visit(root);
    return { text: text.trim(), start, end };
  };
  const textOf = (root: Node): string => exposedText(root).text;

  const BLOCKS =
    'p, li, dd, dt, td, th, caption, figcaption, blockquote, label, legend, h1, h2, h3, h4, h5, h6, [role=heading]';
  /** Fenêtre de texte centrée sur l'élément, dans son bloc. */
  const contextOf = (el: Element): string => {
    const block: Node = el.parentElement?.closest(BLOCKS) ?? el.parentElement ?? el.getRootNode();
    const { text, start, end } = exposedText(block, el);
    const max = settings.contextLength;
    if (text.length <= max) return text;
    const center = (start + end) / 2;
    const from = Math.max(0, Math.min(text.length - max, Math.round(center - max / 2)));
    const chars = text.slice(from, from + max).split('');
    if (from > 0) chars[0] = '…';
    if (from + max < text.length) chars[max - 1] = '…';
    return chars.join('');
  };

  // --- Parcours dans l'ordre du document (racines fantômes ouvertes comprises) ---------------
  const ordered: Element[] = [];
  const walk = (root: Document | ShadowRoot) => {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      ordered.push(el);
      if (el.shadowRoot) walk(el.shadowRoot);
    }
  };
  walk(document);
  const position = new Map(ordered.map((el, index) => [el, index]));

  const name = (el: Element): string => clean(axeApi.commons.text.accessibleText(el));

  const headingLevel = (el: Element): number | null => {
    const tag = /^h([1-6])$/.exec(el.localName);
    if (tag) return Number(tag[1]);
    if (el.getAttribute('role') !== 'heading') return null;
    const level = Number(el.getAttribute('aria-level'));
    return Number.isInteger(level) && level > 0 ? level : 2;
  };
  const headings = ordered
    .filter((el) => headingLevel(el) !== null && isExposed(el))
    .map((el) => ({
      el,
      level: headingLevel(el) ?? 2,
      at: position.get(el) ?? 0,
      text: textOf(el),
    }));
  /** Dernier titre exposé qui précède l'élément. */
  const headingBefore = (el: Element): string | null => {
    const at = position.get(el) ?? 0;
    let found: string | null = null;
    for (const heading of headings) {
      if (heading.at >= at) break;
      found = heading.text;
    }
    return orNull(found ?? '');
  };

  const evidence = (el: Element) => ({
    selector: tool.describe(el).selector,
    html: el.outerHTML.slice(0, settings.htmlLength),
  });

  /** Relevé d'une famille : candidats exposés et nommés, bornés ; total compté. */
  const family = <T>(
    matches: (el: Element) => boolean,
    read: (el: Element) => T | null,
  ): { items: RawItem<T>[]; count: number } => {
    const items: RawItem<T>[] = [];
    let count = 0;
    for (const el of ordered) {
      if (!matches(el) || !isExposed(el)) continue;
      const excerpt = read(el);
      if (excerpt === null) continue;
      count += 1;
      if (items.length < settings.maxItems) items.push({ excerpt, element: evidence(el) });
    }
    return { items, count };
  };

  // --- Images ------------------------------------------------------------------------------
  const imageKind = (el: Element): ImageExcerpt['kind'] | null => {
    if (el instanceof HTMLImageElement) return 'img';
    if (el instanceof HTMLInputElement) return el.type === 'image' ? 'input-image' : null;
    if (el instanceof HTMLAreaElement) return 'area';
    if (el.localName === 'svg') return 'svg';
    return el.getAttribute('role') === 'img' ? 'role-img' : null;
  };
  const fileNameOf = (el: Element): string | null => {
    const src = el.getAttribute('src');
    if (src === null || src.startsWith('data:')) return null;
    const path = src.split(/[?#]/, 1)[0] ?? '';
    const last = path.slice(path.lastIndexOf('/') + 1);
    try {
      return orNull(decodeURIComponent(last));
    } catch {
      return orNull(last);
    }
  };
  const readImage = (el: Element): ImageExcerpt | null => {
    const kind = imageKind(el);
    // `alt=""`, `role=presentation` ou `none` : nom vide pour axe (image décorative, critère 1.2).
    if (kind === null) return null;
    const alternative = name(el);
    if (alternative === '') return null;
    const link = el.parentElement?.closest('a[href], [role=link]');
    const caption = el.closest('figure')?.querySelector(':scope > figcaption');
    return {
      kind,
      alternative,
      fileName: fileNameOf(el),
      context: contextOf(el),
      heading: headingBefore(el),
      link: link ? orNull(name(link)) : null,
      caption: caption ? orNull(textOf(caption)) : null,
    };
  };

  // --- Liens -------------------------------------------------------------------------------
  const isLink = (el: Element): boolean =>
    el.matches('a[href], area[href]') || el.getAttribute('role') === 'link';
  const tableHeadersOf = (el: Element): string | null => {
    const cell = el.closest('td, th');
    if (!(cell instanceof HTMLTableCellElement)) return null;
    const ids = cell.getAttribute('headers');
    if (ids !== null) {
      const texts = ids
        .split(/\s+/)
        .map((id) => (id === '' ? null : (cell.getRootNode() as Document).getElementById(id)))
        .map((header) => (header ? clean(header.textContent) : ''));
      return orNull(clean(texts.join(' ')));
    }
    const row = cell.parentElement;
    const table = cell.closest('table');
    if (!(row instanceof HTMLTableRowElement) || table === null) return null;
    const columnHeaders = Array.from(table.rows)
      .map((other) => other.cells[cell.cellIndex])
      .filter((header) => header !== cell && header?.localName === 'th');
    const rowHeaders = Array.from(row.cells).filter(
      (header) => header !== cell && header.localName === 'th',
    );
    const texts = [...columnHeaders, ...rowHeaders].map((header) => clean(header?.textContent));
    return orNull(texts.filter((text) => text !== '').join(', '));
  };
  const readLink = (el: Element): LinkExcerpt | null => {
    const linkName = name(el);
    if (linkName === '') return null;
    const href = el.getAttribute('href');
    return {
      name: linkName,
      href: href === null ? '' : new URL(href, document.baseURI).href,
      context: contextOf(el),
      heading: headingBefore(el),
      tableHeaders: tableHeadersOf(el),
    };
  };

  // --- Champs ------------------------------------------------------------------------------
  const EXCLUDED_INPUTS = new Set(['hidden', 'submit', 'reset', 'button', 'image']);
  const FIELD_ROLES = new Set([
    'textbox',
    'combobox',
    'listbox',
    'searchbox',
    'spinbutton',
    'slider',
    'checkbox',
    'radio',
    'switch',
  ]);
  const controlOf = (el: Element): string | null => {
    if (el instanceof HTMLInputElement) {
      return EXCLUDED_INPUTS.has(el.type) ? null : `input[${el.type}]`;
    }
    if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return el.localName;
    const role = el.getAttribute('role');
    return role !== null && FIELD_ROLES.has(role) ? `[role=${role}]` : null;
  };
  const labelsOf = (el: Element): HTMLLabelElement[] =>
    'labels' in el && el.labels instanceof NodeList
      ? Array.from(el.labels as NodeListOf<HTMLLabelElement>)
      : [];
  const referenced = (el: Element, attribute: string): Element[] =>
    clean(el.getAttribute(attribute))
      .split(' ')
      .map((id) => (id === '' ? null : (el.getRootNode() as Document).getElementById(id)))
      .filter((ref): ref is HTMLElement => ref !== null);
  /** Valeurs des champs placés dans les étiquettes : le nom accessible les y insère. */
  const embeddedValues = (el: Element): string[] =>
    [...labelsOf(el), ...referenced(el, 'aria-labelledby')]
      .flatMap((label) => Array.from(label.querySelectorAll('input, textarea, select')))
      .flatMap((control) =>
        control instanceof HTMLSelectElement
          ? Array.from(control.selectedOptions).map((option) => option.text)
          : [(control as HTMLInputElement | HTMLTextAreaElement).value],
      )
      .map(clean)
      .filter((value) => value !== '');
  const fieldName = (el: Element): string => {
    let label = name(el);
    for (const value of embeddedValues(el)) label = clean(label.split(value).join(' '));
    return label;
  };
  /** Nom donné par l'auteur seulement (formulaire, groupe : jamais tiré du contenu). */
  const authorName = (el: Element): string | null => {
    const refs = referenced(el, 'aria-labelledby');
    if (refs.length > 0) return orNull(clean(refs.map(textOf).join(' ')));
    return orNull(clean(el.getAttribute('aria-label'))) ?? orNull(clean(el.getAttribute('title')));
  };
  const describedBy = (el: Element): string | null => {
    const refs = referenced(el, 'aria-describedby');
    if (refs.length > 0) return orNull(clean(refs.map((ref) => ref.textContent).join(' ')));
    return orNull(clean(el.getAttribute('aria-description')));
  };
  const groupOf = (el: Element): string | null => {
    const legend = el.closest('fieldset')?.querySelector(':scope > legend');
    if (legend) return orNull(textOf(legend));
    const group = el.parentElement?.closest('[role=group], [role=radiogroup]');
    return group ? authorName(group) : null;
  };
  const formOf = (el: Element): string | null => {
    const form = el.closest('form, [role=form], [role=search]');
    if (form === null) return null;
    return authorName(form) ?? headingBefore(form);
  };
  const readField = (el: Element): FieldExcerpt | null => {
    const control = controlOf(el);
    if (control === null) return null;
    const label = fieldName(el);
    if (label === '') return null;
    const required =
      ('required' in el && el.required === true) || el.getAttribute('aria-required') === 'true';
    return {
      control,
      name: label,
      visibleLabel: orNull(clean(labelsOf(el).map(textOf).join(' '))),
      placeholder: orNull(clean(el.getAttribute('placeholder'))),
      group: groupOf(el),
      description: describedBy(el),
      form: formOf(el),
      heading: headingBefore(el),
      required,
    };
  };

  // --- Page --------------------------------------------------------------------------------
  const meta = (selector: string): string | null =>
    orNull(clean(document.querySelector(selector)?.getAttribute('content')));
  const outline = headings
    .filter((heading) => heading.level <= 3)
    .map((heading) => ({ level: heading.level as 1 | 2 | 3, text: heading.text }));
  const page: PageContext = {
    url: location.href,
    host: location.hostname,
    siteName: meta('meta[property="og:site_name"]') ?? meta('meta[name="application-name"]'),
    description: meta('meta[name="description"]'),
    title: orNull(clean(document.title)),
    lang: document.documentElement.getAttribute('lang'),
    outline: outline.slice(0, settings.outlineLength),
    outlineTotal: outline.length,
  };

  const images = family((el) => imageKind(el) !== null, readImage);
  const links = family(isLink, readLink);
  const fields = family((el) => controlOf(el) !== null, readField);
  const frames = ordered.filter((el) => el.localName === 'iframe' || el.localName === 'frame');
  const warnings =
    frames.length === 0
      ? []
      : [
          frames.length === 1
            ? '1 cadre : son contenu n’est pas jugé.'
            : `${frames.length} cadres : leur contenu n’est pas jugé.`,
        ];
  return {
    images: images.items,
    links: links.items,
    fields: fields.items,
    page,
    counts: { images: images.count, links: links.count, fields: fields.count },
    warnings,
  };
};

/**
 * Relevé brut des éléments à juger (spec 3.3 §4). Injecte axe-core (nom accessible) et l'outil de
 * page commun (sélecteurs) ; la page n'est pas modifiée autrement.
 */
export async function collectExcerpts(page: Page): Promise<RawPageExcerpts> {
  await page.evaluate(axe.source);
  await installFocusToolIn(page);
  await page.evaluate(() => {
    (window as unknown as { axe: typeof axe }).axe.setup(document);
  });
  try {
    return await page.evaluate(collectInPage, {
      maxItems: MAX_COLLECTED_PER_FAMILY,
      htmlLength: HTML_LENGTH,
      contextLength: CONTEXT_LENGTH,
      outlineLength: OUTLINE_LENGTH,
    });
  } finally {
    await page.evaluate(() => {
      (window as unknown as { axe: typeof axe }).axe.teardown();
    });
  }
}
