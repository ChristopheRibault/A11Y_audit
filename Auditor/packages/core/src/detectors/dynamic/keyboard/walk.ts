import type { Page } from 'playwright-core';
import { truncateExcerpt } from '../../excerpt.ts';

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

export type WalkEnd =
  | { kind: 'cycle' }
  | { kind: 'empty' }
  | { kind: 'limit' }
  | { kind: 'loop'; at: FocusTarget }
  | {
      kind: 'stuck';
      at: FocusTarget;
      shiftTabExits: boolean;
      /** `null` : pas essayé (Maj+Tab sortait déjà). */
      escapeExits: boolean | null;
    }
  | { kind: 'frame'; at: FocusTarget };

/** Parcours clavier d'une page, enregistrable en JSON. */
export interface KeyboardWalk {
  /** Élément actif au chargement (`autofocus`, script) ; `null` : `body`. */
  start: FocusTarget | null;
  presses: KeyPress[];
  /** Éléments attendus au parcours, dans l'ordre du document (spec 2.2, §4). */
  expected: FocusTarget[];
  /** Modale ouverte au départ : l'inventaire se limite à son contenu. */
  modal: FocusTarget | null;
  /** Nombre de cadres (`iframe`, `frame`) : leur contenu n'est pas parcouru. */
  frames: number;
  end: WalkEnd;
}

export interface WalkOptions {
  /** Plafond d'appuis (défaut : attendus + 50, 500 au plus). */
  maxPresses?: number;
  /**
   * Appelé dès qu'un piège ou une boucle est détecté, avant les essais de sortie (qui déplacent le
   * focus) : moment de la capture.
   */
  onTrap?: (kind: 'stuck' | 'loop') => Promise<void>;
}

/** Appuis de suite sur le même élément (hors cadre) qui font un piège. */
const STUCK_REPEATS = 3;
/** Appuis de suite dans un même cadre avant d'abandonner. */
const FRAME_REPEATS = 100;
const EXTRA_PRESSES = 50;
const MAX_PRESSES = 500;

/** État relevé dans la page au départ. */
interface WalkSetup {
  start: FocusTarget | null;
  expected: FocusTarget[];
  modal: FocusTarget | null;
  frames: number;
}

/** Outil installé dans la page par `installKeyboardTool`. */
interface KeyboardTool {
  setup(): WalkSetup;
  /** Élément actif et journal des prises de focus depuis l'appel précédent (vidé). */
  step(): KeyPress;
}

/** Longueur d'extrait conservée dans la page, avant la troncature commune côté Node. */
const RAW_HTML_LENGTH = 2000;

/**
 * Exécuté dans la page (passé à `page.evaluate`) : installe `window.__a11yKeyboard`. Autonome : ni
 * import ni fonction extérieure, fonctions fléchées seulement. Écoute les prises de focus dès l'installation.
 */
function installKeyboardTool(rawHtmlLength: number): void {
  const uids = new Map<Element, number>();
  const uidOf = (el: Element): number => {
    let uid = uids.get(el);
    if (uid === undefined) {
      uid = uids.size;
      uids.set(el, uid);
    }
    return uid;
  };
  const clean = (text: string | null | undefined): string =>
    (text ?? '').replace(/\s+/g, ' ').trim();
  const cut = (text: string): string => (text.length > 60 ? `${text.slice(0, 59)}…` : text);

  /** Sélecteur dans la racine de l'élément ; « >> » franchit une racine fantôme. */
  const selectorOf = (el: Element): string => {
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

  const tool: KeyboardTool = {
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
  };
  (window as unknown as { __a11yKeyboard: KeyboardTool }).__a11yKeyboard = tool;
}

/** Extraits tronqués comme partout ailleurs (côté Node). */
function truncated(target: FocusTarget): FocusTarget {
  return { ...target, html: truncateExcerpt(target.html) };
}

function truncatedPress(press: KeyPress): KeyPress {
  return {
    active: press.active === 'body' ? 'body' : truncated(press.active),
    focused: press.focused.map(truncated),
  };
}

async function step(page: Page): Promise<KeyPress> {
  return truncatedPress(
    await page.evaluate(() =>
      (window as unknown as { __a11yKeyboard: KeyboardTool }).__a11yKeyboard.step(),
    ),
  );
}

/** Le focus quitte-t-il `at` par Maj+Tab, puis (sinon) par Échap suivi de Tab ? */
async function tryExits(
  page: Page,
  at: FocusTarget,
): Promise<{ shiftTabExits: boolean; escapeExits: boolean | null }> {
  const leaves = async () => {
    const { active } = await step(page);
    return active === 'body' || active.uid !== at.uid;
  };
  await page.keyboard.press('Shift+Tab');
  if (await leaves()) return { shiftTabExits: true, escapeExits: null };
  await page.keyboard.press('Escape');
  await page.keyboard.press('Tab');
  return { shiftTabExits: false, escapeExits: await leaves() };
}

const isFrame = (target: FocusTarget): boolean => target.tag === 'iframe' || target.tag === 'frame';

/** État du parcours entre deux appuis. */
interface WalkState {
  /** Premier élément atteint (point de départ compris) : y revenir clôt le tour. */
  first: number | undefined;
  previous: number | 'body';
  /** Appuis de suite sur le même élément. */
  repeats: number;
  /** Appuis de suite sur body. */
  bodies: number;
  visited: Set<number>;
}

/** Fin décidée après un appui ; piège et boucle sont complétés ensuite (capture, essais de sortie). */
type Decision =
  | Extract<WalkEnd, { kind: 'cycle' | 'empty' | 'frame' | 'loop' }>
  | { kind: 'stuck'; at: FocusTarget };

/** Met l'état à jour après un appui ; renvoie la fin du parcours, ou `undefined` pour continuer. */
function advance(state: WalkState, active: FocusTarget | 'body'): Decision | undefined {
  if (active === 'body') {
    state.bodies++;
    state.previous = 'body';
    return state.first === undefined && state.bodies >= 2 ? { kind: 'empty' } : undefined;
  }
  state.bodies = 0;

  if (active.uid === state.previous) {
    state.repeats++;
    if (isFrame(active)) {
      return state.repeats >= FRAME_REPEATS ? { kind: 'frame', at: active } : undefined;
    }
    return state.repeats >= STUCK_REPEATS ? { kind: 'stuck', at: active } : undefined;
  }
  state.repeats = 0;
  state.previous = active.uid;

  if (state.first === undefined) state.first = active.uid;
  else if (state.visited.has(active.uid)) {
    return active.uid === state.first ? { kind: 'cycle' } : { kind: 'loop', at: active };
  }
  state.visited.add(active.uid);
  return undefined;
}

/** Parcourt la page à la touche Tab. La page est modifiée (focus, défilement) : page propre requise. */
export async function walkKeyboard(page: Page, options: WalkOptions = {}): Promise<KeyboardWalk> {
  await page.evaluate(installKeyboardTool, RAW_HTML_LENGTH);
  const raw = await page.evaluate(() =>
    (window as unknown as { __a11yKeyboard: KeyboardTool }).__a11yKeyboard.setup(),
  );
  const setup: WalkSetup = {
    ...raw,
    start: raw.start === null ? null : truncated(raw.start),
    expected: raw.expected.map(truncated),
    modal: raw.modal === null ? null : truncated(raw.modal),
  };
  const limit = options.maxPresses ?? Math.min(setup.expected.length + EXTRA_PRESSES, MAX_PRESSES);

  const startUid = setup.start?.uid;
  const state: WalkState = {
    first: startUid,
    previous: startUid ?? 'body',
    repeats: 0,
    bodies: 0,
    visited: new Set(startUid === undefined ? [] : [startUid]),
  };
  const presses: KeyPress[] = [];
  let end: WalkEnd = { kind: 'limit' };

  while (presses.length < limit) {
    await page.keyboard.press('Tab');
    const press = await step(page);
    presses.push(press);
    const decision = advance(state, press.active);
    if (decision === undefined) continue;
    if (decision.kind === 'stuck' || decision.kind === 'loop')
      await options.onTrap?.(decision.kind);
    end =
      decision.kind === 'stuck'
        ? { ...decision, ...(await tryExits(page, decision.at)) }
        : decision;
    break;
  }

  return { ...setup, presses, end };
}
