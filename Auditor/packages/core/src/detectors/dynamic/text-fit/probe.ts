import type { Page } from 'playwright-core';
import { installFocusToolIn, truncated, type FocusTarget, type FocusTool } from '../focus-tool.ts';
import { afterTwoFrames } from '../frames.ts';
import { newOverflows, type BoxMeasure } from './overflows.ts';

/** Zoom graphique de 200 % d'une fenêtre de 1280 × 800. */
export const TEXT_ZOOM_VIEWPORT = { width: 640, height: 400 } as const;

/** Débordements relevés au plus (le total est conservé). */
export const MAX_TEXT_OVERFLOWS = 10;

/** Feuille de test du 10.12.1 ; le sélecteur a la spécificité d'un identifiant. */
export const TEXT_SPACING_CSS =
  ':is(#__a11y-spacing, *) { line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important; }\n' +
  'p:is(#__a11y-spacing, *) { margin-bottom: 2em !important; }';

export interface TextOverflow {
  element: FocusTarget;
  axis: 'vertical' | 'horizontal';
  mode: 'clip' | 'visible';
  excess: number;
}

export interface TextFitProbe {
  /** 10 au plus, dans l'ordre du document. */
  overflows: TextOverflow[];
  overflowsTotal: number;
}

/**
 * Exécuté dans la page : boîtes de texte (spec 2.6 §4). Éléments HTML visibles (ni `visibility:
 * hidden`) avec du texte, hors `html` et `body`, du document et des racines fantômes ouvertes.
 */
const measureTextBoxes = (): BoxMeasure[] => {
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const all: Element[] = [];
  const collect = (scope: Document | ShadowRoot): void => {
    for (const el of Array.from(scope.querySelectorAll('*'))) {
      all.push(el);
      if (el.shadowRoot !== null) collect(el.shadowRoot);
    }
  };
  collect(document);
  const parentOf = (el: Element): Element | null => {
    if (el.parentElement !== null) return el.parentElement;
    const root = el.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  const modeOf = (value: string): BoxMeasure['vertical']['mode'] => {
    if (value === 'hidden' || value === 'clip') return 'clip';
    return value === 'auto' || value === 'scroll' ? 'scroll' : 'visible';
  };
  const isTextBox = (el: Element): el is HTMLElement => {
    if (!(el instanceof HTMLElement) || el === document.documentElement || el === document.body) {
      return false;
    }
    // Sans boîte, hors de l'affichage ou en visibility: hidden : texte non lu. Une boîte de moins
    // de 2 px ou un élément inline (dimensions de défilement nulles) ne peuvent rien signaler :
    // le premier débordait déjà avant la transformation.
    return el.checkVisibility({ visibilityProperty: true }) && (el.textContent ?? '').trim() !== '';
  };
  const measured = new Set<Element>();
  const boxes: BoxMeasure[] = [];
  for (const el of all.filter(isTextBox)) {
    measured.add(el);
    let container = parentOf(el);
    while (container !== null && !measured.has(container)) container = parentOf(container);
    const style = getComputedStyle(el);
    boxes.push({
      uid: tool.uidOf(el),
      container: container === null ? null : tool.uidOf(container),
      vertical: { mode: modeOf(style.overflowY), excess: el.scrollHeight - el.clientHeight },
      horizontal: { mode: modeOf(style.overflowX), excess: el.scrollWidth - el.clientWidth },
    });
  }
  return boxes;
};

/** Exécuté dans la page : feuille d'espacement ajoutée au document et aux racines fantômes ouvertes. */
const injectSpacing = (css: string): void => {
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  const adopt = (scope: Document | ShadowRoot): void => {
    scope.adoptedStyleSheets = [...scope.adoptedStyleSheets, sheet];
    for (const el of Array.from(scope.querySelectorAll('*'))) {
      if (el.shadowRoot !== null) adopt(el.shadowRoot);
    }
  };
  adopt(document);
};

/** Exécuté dans la page : description des éléments retenus, à la même position (`null` si disparu). */
const describeAll = (uids: number[]): (FocusTarget | null)[] => {
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  return uids.map((uid) => {
    const el = tool.elementOf(uid);
    return el === undefined ? null : tool.describe(el);
  });
};

/** Mesure, transformation, nouvelle mesure, comparaison (spec 2.6 §4). */
async function probeTransform(
  page: Page,
  transform: () => Promise<unknown>,
): Promise<TextFitProbe> {
  await installFocusToolIn(page);
  const before = await page.evaluate(measureTextBoxes);
  await transform();
  await afterTwoFrames(page);
  const after = await page.evaluate(measureTextBoxes);
  const all = newOverflows(before, after);
  const kept = all.slice(0, MAX_TEXT_OVERFLOWS);
  const elements = await page.evaluate(
    describeAll,
    kept.map((c) => c.uid),
  );
  return {
    overflows: kept.flatMap(({ axis, mode, excess }, index) => {
      const element = elements[index];
      return element == null ? [] : [{ element: truncated(element), axis, mode, excess }];
    }),
    overflowsTotal: all.length,
  };
}

/** Mesure à 1280 × 800, fenêtre ramenée à 640 × 400, nouvelle mesure (la page reste à 640 px). */
export function probeTextZoom(page: Page): Promise<TextFitProbe> {
  return probeTransform(page, () => page.setViewportSize(TEXT_ZOOM_VIEWPORT));
}

/** Mesure, feuille d'espacement injectée (document et racines fantômes), nouvelle mesure. */
export function probeTextSpacing(page: Page): Promise<TextFitProbe> {
  return probeTransform(page, () => page.evaluate(injectSpacing, TEXT_SPACING_CSS));
}
