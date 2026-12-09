import type { Page } from 'playwright-core';
import {
  focusStep,
  installFocusToolIn,
  truncated,
  type FocusTarget,
  type FocusTool,
} from '../focus-tool.ts';

/** Éléments examinés au plus (spec 2.5 §9 point 3). */
export const MAX_FOCUS_ELEMENTS = 100;

/** Marge autour de l'élément pour les captures, en pixels (spec 2.5 §9 point 2). */
export const FOCUS_CAPTURE_MARGIN = 32;

/** Appuis sur Tab au plus pour tout le parcours, sorties de cadre comprises (comme le parcours clavier). */
export const MAX_FOCUS_PRESSES = 500;

/** Appuis sur Tab au plus pour sortir d'un cadre. */
export const FRAME_EXIT_PRESSES = 100;

/** Captures gardées au plus pour la preuve, par issue (sans changement, recouvert). */
export const MAX_FOCUS_SCREENSHOTS = 10;

export interface FocusCheck {
  element: FocusTarget;
  /**
   * visible : captures différentes ; unchanged : identiques (zone puis fenêtre) ; covered : sous un
   * élément fixé ou collant ; hidden : invisible au focus.
   */
  outcome: 'visible' | 'unchanged' | 'covered' | 'hidden';
  /** Élément fixé qui recouvre (issue `covered` seulement). */
  coveredBy?: FocusTarget;
}

export interface FocusVisibilityProbe {
  /** Éléments examinés, dans l'ordre du parcours. */
  checks: FocusCheck[];
  /** cycle : élément déjà examiné ; empty : deux body de suite ; limit ; frame : focus resté dans un cadre. */
  end: 'cycle' | 'empty' | 'limit' | 'frame';
  /** Cadres traversés sans examen de leur contenu. */
  framesSkipped: number;
}

export interface FocusVisibilityResult {
  probe: FocusVisibilityProbe;
  /** Capture avec focus des premiers éléments `unchanged` et `covered` (10 au plus par issue), indexée comme `checks`. */
  screenshots: ReadonlyMap<number, Uint8Array>;
}

export interface FocusVisibilityOptions {
  /** Éléments examinés au plus (défaut : 100). */
  maxElements?: number;
  /** Appuis sur Tab au plus, sorties de cadre comprises (défaut : 500). */
  maxPresses?: number;
}

/** Zone à capturer autour de l'élément actif. */
interface CaptureZone {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Relevé dans la page : zone à capturer et centre de l'élément (dans la fenêtre). */
interface FocusInspection {
  zone: CaptureZone;
  center: { x: number; y: number };
}

/**
 * Exécuté dans la page : rectangle de l'élément (celui de l'image pour une zone de carte cliquable),
 * agrandi de la marge et limité à la fenêtre, avec son centre ; `null` s'il est invisible (moins de
 * 2 × 2 px, hors fenêtre).
 */
const captureZone = ({ uid, margin }: { uid: number; margin: number }): FocusInspection | null => {
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const el = tool.elementOf(uid);
  if (el === undefined) return null;
  const imageOf = (area: Element): Element | undefined => {
    const name = area.closest('map')?.getAttribute('name');
    return Array.from(document.querySelectorAll('img[usemap]')).find(
      (img) => name !== undefined && img.getAttribute('usemap') === `#${name}`,
    );
  };
  const shown: Element = (el.localName === 'area' ? imageOf(el) : undefined) ?? el;
  const rect = shown.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  const height = document.documentElement.clientHeight;
  const visible =
    rect.width >= 2 &&
    rect.height >= 2 &&
    rect.right > 0 &&
    rect.bottom > 0 &&
    rect.left < width &&
    rect.top < height;
  if (!visible) return null;
  const x = Math.max(0, rect.left - margin);
  const y = Math.max(0, rect.top - margin);
  return {
    zone: {
      x,
      y,
      width: Math.min(width, rect.right + margin) - x,
      height: Math.min(height, rect.bottom + margin) - y,
    },
    center: { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 },
  };
};

/**
 * Exécuté dans la page (spec 2.8 §5) : élément du dessus au point donné ; le plus extérieur de ses
 * ancêtres fixés ou collants (lui compris) qui ne contiennent pas l'élément, ou `null`. Racines fantômes franchies.
 */
const fixedCoverAt = ({ uid, x, y }: { uid: number; x: number; y: number }): FocusTarget | null => {
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const el = tool.elementOf(uid);
  if (el === undefined) return null;
  const parentOf = (node: Element): Element | null => {
    if (node.parentElement !== null) return node.parentElement;
    const root = node.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  /** L'élément et ses ancêtres, du plus proche au plus lointain. */
  const chainOf = (node: Element): Element[] => {
    const chain: Element[] = [];
    for (let n: Element | null = node; n !== null; n = parentOf(n)) chain.push(n);
    return chain;
  };
  const ancestors = chainOf(el);
  // Élément du dessus au point : l'élément lui-même, un descendant ou un ancêtre ne mènent qu'à des
  // ancêtres de l'élément, que le filtre écarte.
  const hit = document.elementFromPoint(x, y);
  if (hit === null) return null;
  const fixed = chainOf(hit).filter(
    (node) =>
      !ancestors.includes(node) && ['fixed', 'sticky'].includes(getComputedStyle(node).position),
  );
  const cover = fixed.at(-1);
  return cover === undefined ? null : tool.describe(cover);
};

/** Exécuté dans la page : donne le focus à l'élément (dans sa racine fantôme s'il y a lieu). */
const focusElement = (uid: number): void => {
  const el = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus.elementOf(uid);
  if (el instanceof HTMLElement || el instanceof SVGElement) el.focus();
};

/** Exécuté dans la page : retire le focus de l'élément (dans sa racine fantôme s'il y a lieu). */
const blurElement = (uid: number): void => {
  const el = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus.elementOf(uid);
  if (el instanceof HTMLElement || el instanceof SVGElement) el.blur();
};

/** Élément actif après un appui : `body` si le focus est sur le document. */
type Active = FocusTarget | 'body';

/** État du parcours (spec 2.5 §3). */
interface Walk {
  page: Page;
  maxElements: number;
  maxPresses: number;
  presses: number;
  seen: Set<number>;
  previousWasBody: boolean;
  checks: FocusCheck[];
  screenshots: Map<number, Uint8Array>;
  /** Captures gardées par issue. */
  captured: { unchanged: number; covered: number };
  framesSkipped: number;
}

/** Tab, puis élément actif. */
async function pressTab(walk: Walk): Promise<Active> {
  walk.presses++;
  await walk.page.keyboard.press('Tab');
  return (await focusStep(walk.page)).active;
}

/** Tab jusqu'à sortir du cadre ; `undefined` si le focus y reste (le plafond d'appuis peut être dépassé de 100). */
async function leaveFrame(walk: Walk, frame: FocusTarget): Promise<Active | undefined> {
  for (let i = 0; i < FRAME_EXIT_PRESSES; i++) {
    // Séquentiel par nature (S9382 sans objet) : chaque appui dépend de l'état laissé par le précédent.
    const active = await pressTab(walk); // NOSONAR
    if (active === 'body' || active.uid !== frame.uid) return active;
  }
  return undefined;
}

/** Résultat de l'examen d'un élément. */
interface Examination {
  outcome: FocusCheck['outcome'];
  coveredBy?: FocusTarget;
  /** Capture de la zone avec focus (issues `unchanged` et `covered`). */
  focused?: Uint8Array;
}

/** Captures avec et sans focus (`clip` absent : la fenêtre), identiques ? Rend le focus d'abord si demandé. */
async function sameWithAndWithoutFocus(
  page: Page,
  uid: number,
  clip?: CaptureZone,
): Promise<{ same: boolean; focused: Buffer }> {
  if (clip === undefined) await page.evaluate(focusElement, uid);
  const focused = await page.screenshot({ clip, animations: 'disabled' });
  await page.evaluate(blurElement, uid);
  const blurred = await page.screenshot({ clip, animations: 'disabled' });
  return { same: focused.equals(blurred), focused };
}

/**
 * Examine l'élément : invisible, recouvert par un élément fixé, puis zone comparée avec et sans
 * focus et, si elle ne change pas, fenêtre entière (spec 2.5 §3, 2.8 §4 et §5).
 */
async function examine(page: Page, element: FocusTarget): Promise<Examination> {
  const inspection = await page.evaluate(captureZone, {
    uid: element.uid,
    margin: FOCUS_CAPTURE_MARGIN,
  });
  if (inspection === null) return { outcome: 'hidden' };
  const { zone, center } = inspection;
  const coveredBy = await page.evaluate(fixedCoverAt, { uid: element.uid, ...center });
  if (coveredBy !== null) {
    const focused = await page.screenshot({ clip: zone, animations: 'disabled' });
    return {
      outcome: 'covered',
      coveredBy: truncated(coveredBy),
      focused: new Uint8Array(focused),
    };
  }
  const local = await sameWithAndWithoutFocus(page, element.uid, zone);
  if (!local.same) return { outcome: 'visible' };
  // L'indicateur peut être dessiné hors de la zone (contour d'une carte entière, spec 2.8 §4).
  const whole = await sameWithAndWithoutFocus(page, element.uid);
  return whole.same
    ? { outcome: 'unchanged', focused: new Uint8Array(local.focused) }
    : { outcome: 'visible' };
}

/** Étape suivante du parcours, selon l'élément actif. */
type WalkStep =
  | { kind: 'end'; end: FocusVisibilityProbe['end'] }
  | { kind: 'body' }
  | { kind: 'frame'; target: FocusTarget }
  | { kind: 'examine'; target: FocusTarget };

/** Décision (spec 2.5 §3, points 2 et 3) ; `undefined` : focus resté dans un cadre. */
function decide(walk: Walk, active: Active | undefined): WalkStep {
  if (walk.presses >= walk.maxPresses) return { kind: 'end', end: 'limit' };
  if (active === undefined) return { kind: 'end', end: 'frame' };
  if (active === 'body') {
    // Deux body de suite ne disent « rien de focalisable » qu'avant tout élément atteint : ensuite, c'est
    // un focus retiré par script (onfocus="blur()"), le parcours continue (plafond d'appuis garanti).
    const nothingReached = walk.previousWasBody && walk.seen.size === 0;
    return nothingReached ? { kind: 'end', end: 'empty' } : { kind: 'body' };
  }
  if (walk.seen.has(active.uid)) return { kind: 'end', end: 'cycle' };
  if (active.tag === 'iframe') return { kind: 'frame', target: active };
  if (walk.checks.length >= walk.maxElements) return { kind: 'end', end: 'limit' };
  return { kind: 'examine', target: active };
}

/** Exécute une étape qui n'est pas une fin ; renvoie l'élément actif suivant. */
async function perform(
  walk: Walk,
  step: Exclude<WalkStep, { kind: 'end' }>,
): Promise<Active | undefined> {
  walk.previousWasBody = step.kind === 'body';
  if (step.kind === 'body') return pressTab(walk);
  walk.seen.add(step.target.uid);
  if (step.kind === 'frame') {
    walk.framesSkipped++;
    return leaveFrame(walk, step.target);
  }
  const { outcome, coveredBy, focused } = await examine(walk.page, step.target);
  if (
    focused !== undefined &&
    (outcome === 'unchanged' || outcome === 'covered') &&
    walk.captured[outcome] < MAX_FOCUS_SCREENSHOTS
  ) {
    walk.captured[outcome]++;
    walk.screenshots.set(walk.checks.length, focused);
  }
  walk.checks.push(
    coveredBy === undefined
      ? { element: step.target, outcome }
      : { element: step.target, outcome, coveredBy },
  );
  return pressTab(walk);
}

/** Parcourt la page au clavier et compare chaque élément avec et sans focus (spec 2.5 §3). */
export async function probeFocusVisibility(
  page: Page,
  options: FocusVisibilityOptions = {},
): Promise<FocusVisibilityResult> {
  await installFocusToolIn(page);
  const walk: Walk = {
    page,
    maxElements: options.maxElements ?? MAX_FOCUS_ELEMENTS,
    maxPresses: options.maxPresses ?? MAX_FOCUS_PRESSES,
    presses: 0,
    seen: new Set(),
    previousWasBody: false,
    checks: [],
    screenshots: new Map(),
    captured: { unchanged: 0, covered: 0 },
    framesSkipped: 0,
  };
  let step = decide(walk, await pressTab(walk));
  // Arrêt garanti : chaque tour appuie au moins une fois sur Tab, et decide s'arrête au plafond d'appuis.
  while (step.kind !== 'end') {
    // Séquentiel par nature (S9382 sans objet) : chaque appui dépend de l'état laissé par le précédent.
    step = decide(walk, await perform(walk, step)); // NOSONAR
  }
  const { checks, framesSkipped, screenshots } = walk;
  return { probe: { checks, end: step.end, framesSkipped }, screenshots };
}
