import type { Page } from 'playwright-core';
import { focusStep, installFocusToolIn, type FocusTarget, type FocusTool } from '../focus-tool.ts';

/** Éléments examinés au plus (spec 2.5 §9 point 3). */
export const MAX_FOCUS_ELEMENTS = 100;

/** Marge autour de l'élément pour les captures, en pixels (spec 2.5 §9 point 2). */
export const FOCUS_CAPTURE_MARGIN = 32;

/** Appuis sur Tab au plus pour tout le parcours, sorties de cadre comprises (comme le parcours clavier). */
export const MAX_FOCUS_PRESSES = 500;

/** Appuis sur Tab au plus pour sortir d'un cadre. */
export const FRAME_EXIT_PRESSES = 100;

/** Captures gardées au plus pour la preuve (éléments sans changement). */
export const MAX_FOCUS_SCREENSHOTS = 10;

export interface FocusCheck {
  element: FocusTarget;
  /** visible : captures différentes ; unchanged : identiques ; hidden : invisible au focus. */
  outcome: 'visible' | 'unchanged' | 'hidden';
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
  /** Capture avec focus des premiers éléments `unchanged` (10 au plus), indexée comme `checks`. */
  screenshots: ReadonlyMap<number, Uint8Array>;
}

export interface FocusVisibilityOptions {
  /** Éléments examinés au plus (défaut : 100). */
  maxElements?: number;
  /** Appuis sur Tab au plus, sorties de cadre comprises (défaut : 500). */
  maxPresses?: number;
}

/** Zone à capturer autour de l'élément actif, ou `null` s'il est invisible au focus. */
interface CaptureZone {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Exécuté dans la page : rectangle de l'élément (celui de l'image pour une zone de carte cliquable),
 * agrandi de la marge et limité à la fenêtre ; `null` s'il est invisible (moins de 2 × 2 px, hors fenêtre).
 */
const captureZone = ({ uid, margin }: { uid: number; margin: number }): CaptureZone | null => {
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const el = tool.elementOf(uid);
  if (el === undefined) return null;
  let shown: Element = el;
  if (el.localName === 'area') {
    const name = el.closest('map')?.getAttribute('name');
    const image = Array.from(document.querySelectorAll('img[usemap]')).find(
      (img) => name !== undefined && img.getAttribute('usemap') === `#${name}`,
    );
    if (image !== undefined) shown = image;
  }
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
    x,
    y,
    width: Math.min(width, rect.right + margin) - x,
    height: Math.min(height, rect.bottom + margin) - y,
  };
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

/** Compare la zone de l'élément avec et sans focus ; garde la capture avec focus si rien ne change. */
async function examine(
  page: Page,
  element: FocusTarget,
): Promise<{ outcome: FocusCheck['outcome']; focused?: Uint8Array }> {
  const zone = await page.evaluate(captureZone, {
    uid: element.uid,
    margin: FOCUS_CAPTURE_MARGIN,
  });
  if (zone === null) return { outcome: 'hidden' };
  const focused = await page.screenshot({ clip: zone, animations: 'disabled' });
  await page.evaluate(blurElement, element.uid);
  const blurred = await page.screenshot({ clip: zone, animations: 'disabled' });
  return focused.equals(blurred)
    ? { outcome: 'unchanged', focused: new Uint8Array(focused) }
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
  const { outcome, focused } = await examine(walk.page, step.target);
  if (focused !== undefined && walk.screenshots.size < MAX_FOCUS_SCREENSHOTS) {
    walk.screenshots.set(walk.checks.length, focused);
  }
  walk.checks.push({ element: step.target, outcome });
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
