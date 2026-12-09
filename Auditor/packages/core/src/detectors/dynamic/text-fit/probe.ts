import type { Page } from 'playwright-core';
import { installFocusToolIn, truncated, type FocusTarget, type FocusTool } from '../focus-tool.ts';
import { afterAnimations, afterTwoFrames } from '../frames.ts';
import { newOverflows, type BoxMeasure, type NewOverflowsOptions } from './overflows.ts';

/** Zoom graphique de 200 % d'une fenêtre de 1280 × 800. */
export const TEXT_ZOOM_VIEWPORT = { width: 640, height: 400 } as const;

/** Attente au plus de la fin des transitions lancées par la transformation (spec 2.8 §9). */
export const TEXT_FIT_ANIMATION_WAIT_MS = 2000;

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
    // de 2 px présente avant débordait déjà ; apparue avec la transformation, elle est ignorée
    // (spec 2.8 §2). Un élément inline a des dimensions de défilement nulles.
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

/** Excédent du texte visible d'une boîte, par axe, en px (0 si rien ne dépasse). */
interface VisibleTextExcess {
  vertical: number;
  horizontal: number;
}

/**
 * Exécuté dans la page (spec 2.8 §9) : pour chaque boîte, excédent de son texte visible. Rectangle
 * de chaque nœud de texte non vide dont le parent est visible, rogné par chaque ancêtre qui coupe ou
 * défile, reporté sur les boîtes qui le contiennent ; mesuré par rapport à la boîte de remplissage.
 */
const measureVisibleText = (uids: number[]): VisibleTextExcess[] => {
  interface Extent {
    top: number;
    right: number;
    bottom: number;
    left: number;
  }
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const extents = new Map<Element, Extent | null>();
  for (const uid of uids) {
    const el = tool.elementOf(uid);
    if (el !== undefined) extents.set(el, null);
  }
  const parentOf = (node: Node): Element | null => {
    if (node.parentElement !== null) return node.parentElement;
    const root = node.getRootNode();
    return root instanceof ShadowRoot ? root.host : null;
  };
  /** Boîte de remplissage : là où le contenu est visible sans défiler. */
  const paddingBox = (el: Element): Extent => {
    const rect = el.getBoundingClientRect();
    const top = rect.top + el.clientTop;
    const left = rect.left + el.clientLeft;
    return { top, left, bottom: top + el.clientHeight, right: left + el.clientWidth };
  };
  /**
   * Rogné par l'élément s'il coupe ou défile. Les deux axes : un axe `visible` à côté d'un axe qui
   * coupe n'existe qu'avec `overflow: clip` (sinon `visible` devient `auto`).
   */
  const clipTo = (el: Element, r: Extent): Extent => {
    const { overflowX, overflowY } = getComputedStyle(el);
    if (overflowX === 'visible' && overflowY === 'visible') return r;
    const box = paddingBox(el);
    return {
      top: Math.max(r.top, box.top),
      right: Math.min(r.right, box.right),
      bottom: Math.min(r.bottom, box.bottom),
      left: Math.max(r.left, box.left),
    };
  };
  const extend = (el: Element, r: Extent): void => {
    const e = extents.get(el);
    extents.set(
      el,
      e == null
        ? r
        : {
            top: Math.min(e.top, r.top),
            right: Math.max(e.right, r.right),
            bottom: Math.max(e.bottom, r.bottom),
            left: Math.min(e.left, r.left),
          },
    );
  };
  const visitText = (node: Text): void => {
    const start = parentOf(node);
    // Nœud fait d'espaces : rien à mesurer (raccourci, la plupart des nœuds de texte d'une page).
    if (start === null || node.data.trim() === '') return;
    if (!start.checkVisibility({ visibilityProperty: true })) return;
    const range = document.createRange();
    range.selectNodeContents(node);
    const { top, right, bottom, left } = range.getBoundingClientRect();
    let r: Extent = { top, right, bottom, left };
    // Rectangle vidé par un ancêtre qui coupe : plus rien à reporter plus haut (raccourci).
    for (
      let el: Element | null = start;
      el !== null && r.bottom > r.top && r.right > r.left;
      el = parentOf(el)
    ) {
      if (extents.has(el)) extend(el, r);
      r = clipTo(el, r);
    }
  };
  const visitScope = (scope: Document | ShadowRoot): void => {
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
      visitText(node as Text);
    }
    for (const el of Array.from(scope.querySelectorAll('*'))) {
      if (el.shadowRoot !== null) visitScope(el.shadowRoot);
    }
  };
  visitScope(document);
  return uids.map((uid) => {
    const el = tool.elementOf(uid);
    const e = el === undefined ? null : (extents.get(el) ?? null);
    if (el === undefined || e === null) return { vertical: 0, horizontal: 0 };
    const box = paddingBox(el);
    return {
      vertical: Math.max(e.bottom - box.bottom, box.top - e.top, 0),
      horizontal: Math.max(e.right - box.right, box.left - e.left, 0),
    };
  });
};

/** Boîtes mesurées ; excédent de chaque axe ramené à celui du texte visible (spec 2.8 §9). */
async function measure(page: Page): Promise<BoxMeasure[]> {
  const boxes = await page.evaluate(measureTextBoxes);
  const text = await page.evaluate(
    measureVisibleText,
    boxes.map((b) => b.uid),
  );
  return boxes.map((box, i) => {
    const visible = text[i] ?? { vertical: 0, horizontal: 0 };
    return {
      ...box,
      vertical: { ...box.vertical, excess: Math.min(box.vertical.excess, visible.vertical) },
      horizontal: {
        ...box.horizontal,
        excess: Math.min(box.horizontal.excess, visible.horizontal),
      },
    };
  });
}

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

/** Mesure, transformation, fin des transitions, nouvelle mesure, comparaison (spec 2.6 §4, 2.8 §9). */
async function probeTransform(
  page: Page,
  transform: () => Promise<unknown>,
  options: NewOverflowsOptions = {},
): Promise<TextFitProbe> {
  await installFocusToolIn(page);
  const before = await measure(page);
  await transform();
  await afterTwoFrames(page);
  await afterAnimations(page, TEXT_FIT_ANIMATION_WAIT_MS);
  const after = await measure(page);
  const all = newOverflows(before, after, options);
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

/**
 * Mesure à 1280 × 800, fenêtre ramenée à 640 × 400, nouvelle mesure (la page reste à 640 px). Un
 * débordement horizontal visible fait défiler la page : il relève du reflow (10.11), pas du zoom.
 */
export function probeTextZoom(page: Page): Promise<TextFitProbe> {
  return probeTransform(page, () => page.setViewportSize(TEXT_ZOOM_VIEWPORT), {
    horizontalVisible: false,
  });
}

/** Mesure, feuille d'espacement injectée (document et racines fantômes), nouvelle mesure. */
export function probeTextSpacing(page: Page): Promise<TextFitProbe> {
  return probeTransform(page, () => page.evaluate(injectSpacing, TEXT_SPACING_CSS));
}
