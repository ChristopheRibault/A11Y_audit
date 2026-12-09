import type { Page } from 'playwright-core';
import { installFocusToolIn, truncated, type FocusTarget, type FocusTool } from '../focus-tool.ts';
import { afterTwoFrames } from '../frames.ts';

/** Fenêtres d'un téléphone, en paysage puis en portrait (spec 2.7 §4.2). */
export const ORIENTATION_LANDSCAPE = { width: 844, height: 390 } as const;
export const ORIENTATION_PORTRAIT = { width: 390, height: 844 } as const;
/** Longueur de l'extrait du texte visible (début du texte, « … » compris s'il est coupé). */
export const ORIENTATION_EXCERPT_LENGTH = 100;

export type Orientation = 'landscape' | 'portrait';

export interface RotatedElement {
  element: FocusTarget;
  angle: 90 | 270;
}

export interface OrientationMeasure {
  viewport: { width: number; height: number };
  /** Caractères du texte visible (espaces ramenés à une seule). */
  textLength: number;
  textExcerpt: string;
  /** Éléments pivotés d'un quart de tour, les plus extérieurs. */
  rotated: RotatedElement[];
}

export interface OrientationProbe {
  landscape: OrientationMeasure;
  portrait: OrientationMeasure;
}

export interface OrientationResult {
  probe: OrientationProbe;
  /** Captures de la fenêtre dans chaque orientation (gardées par le détecteur s'il y a des constats). */
  screenshots: Record<Orientation, Uint8Array>;
}

/**
 * Exécuté dans la page : texte visible (spec 2.7 §4.2), document et racines fantômes ouvertes.
 * Nœuds texte dont le parent est visible, espaces ramenées à une seule.
 */
const measureVisibleText = (
  excerptLength: number,
): Pick<OrientationMeasure, 'textLength' | 'textExcerpt'> => {
  const roots: (Document | ShadowRoot)[] = [document];
  // Les racines trouvées en cours de route sont parcourues à leur tour.
  for (const root of roots) {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el.shadowRoot !== null) roots.push(el.shadowRoot);
    }
  }
  const visible = (el: Element): boolean => {
    const rect = el.getBoundingClientRect();
    return (
      el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
      rect.width > 0 &&
      rect.height > 0
    );
  };
  const texts: string[] = [];
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
      const parent = node.parentElement;
      if (text !== '' && parent !== null && visible(parent)) texts.push(text);
    }
  }
  const text = texts.join(' ');
  const textExcerpt = text.length > excerptLength ? `${text.slice(0, excerptLength - 1)}…` : text;
  return { textLength: text.length, textExcerpt };
};

/**
 * Exécuté dans la page : éléments pivotés d'un quart de tour, les plus extérieurs (spec 2.7 §4.2).
 * `html`, `body`, ou tout élément visible qui couvre au moins la moitié de la fenêtre.
 */
const findRotated = (): RotatedElement[] => {
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const roots: (Document | ShadowRoot)[] = [document];
  const elements: Element[] = [];
  for (const root of roots) {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      elements.push(el);
      if (el.shadowRoot !== null) roots.push(el.shadowRoot);
    }
  }
  // Angle total (transform puis rotate), en degrés, ramené entre 0 et 360. La valeur calculée de
  // rotate est toujours en degrés, quelle que soit l'unité écrite (rad, turn…).
  const angleOf = (el: Element): number => {
    const style = getComputedStyle(el);
    let angle = 0;
    const matrix = /^matrix(?:3d)?\(([^)]*)\)$/.exec(style.transform);
    if (matrix !== null) {
      const [a = 1, b = 0] = (matrix[1] ?? '').split(',').map(Number);
      angle += (Math.atan2(b, a) * 180) / Math.PI;
    }
    if (style.rotate !== 'none') angle += Number.parseFloat(style.rotate.split(' ').pop() ?? '0');
    return ((angle % 360) + 360) % 360;
  };
  /** Quart de tour à 1° près, sinon `null`. */
  const quarterOf = (angle: number): RotatedElement['angle'] | null => {
    if (Math.abs(angle - 90) <= 1) return 90;
    if (Math.abs(angle - 270) <= 1) return 270;
    return null;
  };
  const halfViewport = (window.innerWidth * window.innerHeight) / 2;
  const isLarge = (el: Element): boolean => {
    if (el === document.documentElement || el === document.body) return true;
    const rect = el.getBoundingClientRect();
    return rect.width * rect.height >= halfViewport;
  };
  const parentOf = (el: Element): Element | null => {
    if (el.parentElement !== null) return el.parentElement;
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  const rotatedSet = new Set<Element>();
  /** Un ancêtre (à travers les hôtes fantômes) est-il déjà pivoté ? */
  const insideRotated = (el: Element): boolean => {
    for (let node = parentOf(el); node !== null; node = parentOf(node)) {
      if (rotatedSet.has(node)) return true;
    }
    return false;
  };
  const rotated: RotatedElement[] = [];
  for (const el of elements) {
    const quarter = isLarge(el) && el.checkVisibility() ? quarterOf(angleOf(el)) : null;
    if (quarter === null) continue;
    // Les plus extérieurs seulement : un élément pivoté dans un élément pivoté n'est pas désigné.
    if (!insideRotated(el)) rotated.push({ element: tool.describe(el), angle: quarter });
    rotatedSet.add(el);
  }
  return rotated;
};

/** Fenêtre de l'orientation, deux images d'animation, mesure et capture. */
async function measureIn(
  page: Page,
  viewport: { width: number; height: number },
): Promise<{ measure: OrientationMeasure; screenshot: Uint8Array }> {
  await page.setViewportSize(viewport);
  await afterTwoFrames(page);
  const text = await page.evaluate(measureVisibleText, ORIENTATION_EXCERPT_LENGTH);
  const rotated = (await page.evaluate(findRotated)).map((r) => ({
    ...r,
    element: truncated(r.element),
  }));
  const screenshot = new Uint8Array(await page.screenshot());
  return { measure: { ...text, rotated, viewport: { ...viewport } }, screenshot };
}

/** Mesure en paysage puis en portrait ; la page reste en portrait (spec 2.7 §4.2). */
export async function probeOrientation(page: Page): Promise<OrientationResult> {
  await installFocusToolIn(page);
  const landscape = await measureIn(page, ORIENTATION_LANDSCAPE);
  const portrait = await measureIn(page, ORIENTATION_PORTRAIT);
  return {
    probe: { landscape: landscape.measure, portrait: portrait.measure },
    screenshots: { landscape: landscape.screenshot, portrait: portrait.screenshot },
  };
}
