import type { Page } from 'playwright-core';
import { truncateExcerpt } from '../excerpt.ts';

/** Élément relevé pendant le parcours (attendu, actif, ou ayant reçu le focus). */
export interface FocusTarget {
  /** Identifiant attribué dans la page, stable pendant le parcours. */
  uid: number;
  /** `#id` si l'id est unique, sinon chemin depuis `body` ; « >> » franchit une racine fantôme. */
  selector: string;
  tag: string;
  /** Nom lisible : aria-label, texte, title, value, placeholder (60 caractères au plus). */
  name: string;
  /** Extrait de l'élément (troncature commune). */
  html: string;
  /** Bouton radio : identifiant de son groupe (même nom, même formulaire). */
  radioGroup?: string;
}

/** Un appui sur Tab. */
export interface KeyPress {
  /** Élément actif après l'appui (à travers les racines fantômes ; un `iframe` si le focus est dedans). */
  active: FocusTarget | 'body';
  /** Éléments qui ont reçu le focus pendant l'appui (événements `focus`), dans l'ordre. */
  focused: FocusTarget[];
}

/** État relevé dans la page au départ (parcours clavier). */
export interface FocusSetup {
  start: FocusTarget | null;
  expected: FocusTarget[];
  modal: FocusTarget | null;
  frames: number;
}

/** Outil installé dans la page par `installFocusTool` (`window.__a11yFocus`). */
export interface FocusTool {
  setup(): FocusSetup;
  /** Élément actif et journal des prises de focus depuis l'appel précédent (vidé). */
  step(): KeyPress;
  /** Description d'un élément (l'enregistre s'il est nouveau). */
  describe(el: Element): FocusTarget;
  /** Élément enregistré sous ce `uid`. */
  elementOf(uid: number): Element | undefined;
  /** Identifiant de l'élément (l'enregistre s'il est nouveau), sans le décrire. */
  uidOf(el: Element): number;
}

/** Longueur d'extrait conservée dans la page, avant la troncature commune côté Node. */
const RAW_HTML_LENGTH = 2000;

/**
 * Exécuté dans la page (passé à `page.evaluate`) : installe `window.__a11yFocus`. Autonome : ni
 * import ni fonction extérieure, fonctions fléchées seulement. Écoute les prises de focus dès l'installation.
 */
function installFocusTool(rawHtmlLength: number): void {
  const uids = new Map<Element, number>();
  const elements: Element[] = [];
  const uidOf = (el: Element): number => {
    let uid = uids.get(el);
    if (uid === undefined) {
      uid = elements.length;
      uids.set(el, uid);
      elements.push(el);
    }
    return uid;
  };
  const clean = (text: string | null | undefined): string =>
    (text ?? '').replace(/\s+/g, ' ').trim();
  const cut = (text: string): string => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

  /** Sélecteur dans la racine de l'élément ; « >> » franchit une racine fantôme. */
  const selectorOf = (el: Element): string => {
    // html est hors du chemin construit depuis body (élément pivoté, spec 2.7).
    if (el === document.documentElement) return 'html';
    const root = el.getRootNode();
    const inShadow = root instanceof ShadowRoot;
    let own: string;
    const id = el.id === '' ? '' : `#${CSS.escape(el.id)}`;
    if (id !== '' && (root as Document | ShadowRoot).querySelectorAll(id).length === 1) {
      own = id;
    } else {
      const steps: string[] = [];
      let node: Element = el;
      while (node !== document.body) {
        const parent: Element | null = node.parentElement;
        const siblings = Array.from(parent?.children ?? (root as ShadowRoot).children);
        const same = siblings.filter((c) => c.localName === node.localName);
        steps.unshift(`${node.localName}:nth-of-type(${same.indexOf(node) + 1})`);
        if (parent === null) break;
        node = parent;
      }
      own = (inShadow ? steps : ['body', ...steps]).join(' > ');
    }
    return inShadow ? `${selectorOf(root.host)} >> ${own}` : own;
  };

  const describe = (el: Element): FocusTarget => {
    const name =
      clean(el.getAttribute('aria-label')) ||
      clean(el.textContent) ||
      clean(el.getAttribute('title')) ||
      clean(el.getAttribute('value')) ||
      clean(el.getAttribute('placeholder'));
    const target: FocusTarget = {
      uid: uidOf(el),
      selector: selectorOf(el),
      tag: el.localName,
      name: cut(name),
      html: el.outerHTML.slice(0, rawHtmlLength),
    };
    if (el instanceof HTMLInputElement && el.type === 'radio' && el.name !== '') {
      const scope = el.form === null ? 'document' : `form-${uidOf(el.form)}`;
      target.radioGroup = `${scope}:${el.name}`;
    }
    return target;
  };

  /** Élément actif, à travers les racines fantômes ouvertes ; `null` : document. */
  const activeElement = (): Element | null => {
    let active = document.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return active === null || active === document.body || active === document.documentElement
      ? null
      : active;
  };

  let log: Element[] = [];
  // `focus` en capture plutôt que `focusin` : Chromium omet `focusin` quand le gestionnaire `focus` de
  // l'élément déplace ou retire aussitôt le focus, cas précis que le journal doit voir.
  window.addEventListener(
    'focus',
    (event) => {
      const [target] = event.composedPath();
      if (target instanceof Element) log.push(target);
    },
    true,
  );

  /** Atteignable à Tab selon HTML (spec 2.2, §4), hors visibilité et modale. */
  const isTabbable = (el: Element): boolean => {
    const tabindex = el.hasAttribute('tabindex')
      ? Number.parseInt(el.getAttribute('tabindex') ?? '', 10)
      : Number.NaN;
    if (tabindex < 0) return false;
    if (['iframe', 'frame', 'embed', 'object'].includes(el.localName)) return false;
    if (el.matches(':disabled') || el.closest('[inert]') !== null) return false;
    const native =
      el.matches(
        'a[href], area[href], button, select, textarea, audio[controls], video[controls]',
      ) ||
      (el instanceof HTMLInputElement && el.type !== 'hidden') ||
      (el.localName === 'summary' &&
        el.parentElement?.localName === 'details' &&
        el.parentElement.querySelector(':scope > summary') === el) ||
      (el instanceof HTMLElement &&
        el.isContentEditable &&
        !(el.parentElement?.isContentEditable ?? false));
    return native || tabindex >= 0;
  };

  const findModal = (): Element | null =>
    document.querySelector('dialog:modal') ??
    Array.from(
      document.querySelectorAll(
        '[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]',
      ),
    ).find((el) => el.checkVisibility({ visibilityProperty: true })) ??
    null;

  /** Éléments de la racine et de ses racines fantômes ouvertes, dans l'ordre du document. */
  const elementsOf = (root: Document | ShadowRoot | Element): Element[] =>
    Array.from(root.querySelectorAll('*')).flatMap((el) =>
      el.shadowRoot === null ? [el] : [el, ...elementsOf(el.shadowRoot)],
    );

  const expectedElements = (modal: Element | null): Element[] => {
    const candidates = (modal === null ? elementsOf(document) : elementsOf(modal)).filter(
      (el) => isTabbable(el) && el.checkVisibility({ visibilityProperty: true }),
    );
    // Groupe radio : un seul élément attendu, le bouton coché, sinon le premier.
    const groups = new Map<string, HTMLInputElement[]>();
    for (const el of candidates) {
      if (el instanceof HTMLInputElement && el.type === 'radio' && el.name !== '') {
        const key = `${el.form === null ? '' : uidOf(el.form)}:${el.name}`;
        groups.set(key, [...(groups.get(key) ?? []), el]);
      }
    }
    const representatives = new Set(
      [...groups.values()].map((group) => group.find((el) => el.checked) ?? group[0]),
    );
    return candidates.filter(
      (el) =>
        !(el instanceof HTMLInputElement && el.type === 'radio' && el.name !== '') ||
        representatives.has(el),
    );
  };

  const tool: FocusTool = {
    setup: () => {
      const modal = findModal();
      const start = activeElement();
      const expected = expectedElements(modal).map(describe);
      log = [];
      return {
        start: start === null ? null : describe(start),
        expected,
        modal: modal === null ? null : describe(modal),
        frames: document.querySelectorAll('iframe, frame').length,
      };
    },
    step: () => {
      const focused = log.map(describe);
      log = [];
      const active = activeElement();
      return { active: active === null ? 'body' : describe(active), focused };
    },
    describe,
    elementOf: (uid) => elements[uid],
    uidOf,
  };
  (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus = tool;
}

/** Installe l'outil dans la page (une fois par page). */
export async function installFocusToolIn(page: Page): Promise<void> {
  await page.evaluate(installFocusTool, RAW_HTML_LENGTH);
}

/** Extraits tronqués comme partout ailleurs (côté Node). */
export function truncated(target: FocusTarget): FocusTarget {
  return { ...target, html: truncateExcerpt(target.html) };
}

function truncatedPress(press: KeyPress): KeyPress {
  return {
    active: press.active === 'body' ? 'body' : truncated(press.active),
    focused: press.focused.map(truncated),
  };
}

/** Élément actif et prises de focus depuis l'appel précédent. */
export async function focusStep(page: Page): Promise<KeyPress> {
  return truncatedPress(
    await page.evaluate(() => (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus.step()),
  );
}

/** Point de départ, éléments attendus, modale, cadres (parcours clavier, spec 2.2 §4). */
export async function focusSetup(page: Page): Promise<FocusSetup> {
  const raw = await page.evaluate(() =>
    (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus.setup(),
  );
  return {
    ...raw,
    start: raw.start === null ? null : truncated(raw.start),
    expected: raw.expected.map(truncated),
    modal: raw.modal === null ? null : truncated(raw.modal),
  };
}
