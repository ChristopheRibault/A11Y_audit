import type { Page } from 'playwright-core';
import { installFocusToolIn, truncated, type FocusTarget, type FocusTool } from '../focus-tool.ts';

/** Fenêtre réduite : 1280 × 1024 agrandie à 400 % (spec 2.4 §3). */
export const REFLOW_VIEWPORT = { width: 320, height: 256 } as const;

/** Éléments responsables relevés au plus (le total est conservé). */
export const MAX_REFLOW_OFFENDERS = 10;

/** Balises des cas particuliers du critère (plus le code), spec 2.4 §9 point 5. */
export type ReflowException =
  | 'img'
  | 'picture'
  | 'svg'
  | 'canvas'
  | 'video'
  | 'iframe'
  | 'object'
  | 'embed'
  | 'map'
  | 'table'
  | 'pre'
  | 'code';

export interface ReflowOffender {
  element: FocusTarget;
  /** box : la boîte dépasse ; content : seul son contenu dépasse (mot trop long…). */
  cause: 'box' | 'content';
  /** Pixels au-delà du bord droit de la fenêtre, arrondis. */
  overflowBy: number;
  /** Balise d'exception trouvée sur l'élément ou un ancêtre. */
  exception: ReflowException | null;
}

export interface ReflowProbe {
  viewport: { width: number; height: number };
  writingMode: 'horizontal' | 'vertical';
  clientWidth: number;
  scrollWidth: number;
  /** scrollWidth > clientWidth + 1. */
  overflows: boolean;
  /** scroll : l'utilisateur peut défiler ; clip : overflow-x hidden ou clip, le contenu est coupé. */
  viewportOverflow: 'scroll' | 'clip';
  offenders: ReflowOffender[];
  offendersTotal: number;
}

/** Relevé brut, dans la page (spec 2.4 §3, points 2 à 5). Autonome : fonctions fléchées seulement. */
const measureReflow = (max: number): Omit<ReflowProbe, 'viewport'> => {
  const exceptionTags = new Set([
    'img',
    'picture',
    'svg',
    'canvas',
    'video',
    'iframe',
    'object',
    'embed',
    'map',
    'table',
    'pre',
    'code',
  ]);
  // Éléments remplacés : leur boîte compte même en affichage « inline ».
  const replacedTags = new Set([
    'img',
    'svg',
    'video',
    'canvas',
    'iframe',
    'object',
    'embed',
    'input',
    'select',
    'textarea',
  ]);
  window.scrollTo(0, 0);
  const root = document.documentElement;
  const body = document.body as HTMLElement | null;
  const clientWidth = root.clientWidth;
  const scrollWidth = root.scrollWidth;
  const edge = clientWidth + 1;
  const rootStyle = getComputedStyle(root);
  // Propagation CSS : l'overflow de body s'applique à la fenêtre quand celui de html est « visible ».
  const viewportX =
    rootStyle.overflowX === 'visible' && body !== null
      ? getComputedStyle(body).overflowX
      : rootStyle.overflowX;
  const viewportOverflow = viewportX === 'hidden' || viewportX === 'clip' ? 'clip' : 'scroll';
  const writingMode = rootStyle.writingMode === 'horizontal-tb' ? 'horizontal' : 'vertical';
  const overflows = scrollWidth > edge;
  const result = { writingMode, clientWidth, scrollWidth, overflows, viewportOverflow } as const;
  if (!overflows) return { ...result, offenders: [], offendersTotal: 0 };

  const parentOf = (el: Element): Element | null => {
    if (el.parentElement !== null) return el.parentElement;
    const host = el.getRootNode();
    return host instanceof ShadowRoot ? host.host : null;
  };
  const all: Element[] = [];
  const collect = (scope: Document | ShadowRoot): void => {
    for (const el of Array.from(scope.querySelectorAll('*'))) {
      all.push(el);
      if (el.shadowRoot !== null) collect(el.shadowRoot);
    }
  };
  collect(document);

  // Débordement sans effet sur la page : élément fixe, ou ancêtre qui défile ou rogne.
  const contained = new Map<Element, boolean>();
  const isContained = (el: Element): boolean => {
    const known = contained.get(el);
    if (known !== undefined) return known;
    const parent = parentOf(el);
    const value =
      getComputedStyle(el).position === 'fixed' ||
      (parent !== null &&
        (isContained(parent) ||
          (parent !== root &&
            parent !== body &&
            getComputedStyle(parent).overflowX !== 'visible')));
    contained.set(el, value);
    return value;
  };
  const eligible = all.filter(
    (el) =>
      el !== root &&
      el !== body &&
      !isContained(el) &&
      el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
  );
  const isAncestor = (ancestor: Element, el: Element): boolean => {
    for (let node = parentOf(el); node !== null; node = parentOf(node)) {
      if (node === ancestor) return true;
    }
    return false;
  };

  // Boîtes qui dépassent (les plus extérieures) ; un « inline » non remplacé n'est qu'une ligne de texte.
  const boxes = eligible.filter((el) => {
    const inline = getComputedStyle(el).display === 'inline' && !replacedTags.has(el.localName);
    return !inline && el.getBoundingClientRect().right > edge;
  });
  let cause: 'box' | 'content' = 'box';
  let chosen = boxes.filter((el) => !boxes.some((other) => isAncestor(other, el)));
  let extent = (el: Element): number => el.getBoundingClientRect().right;
  if (chosen.length === 0) {
    // Contenus qui dépassent (les plus intérieurs) : mot trop long, ligne de code…
    cause = 'content';
    extent = (el) => el.getBoundingClientRect().left + el.scrollWidth;
    const contents = eligible.filter(
      (el) => getComputedStyle(el).overflowX === 'visible' && extent(el) > edge,
    );
    chosen = contents.filter((el) => !contents.some((other) => isAncestor(el, other)));
  }

  const exceptionOf = (el: Element): string | null => {
    for (let node: Element | null = el; node !== null; node = parentOf(node)) {
      if (exceptionTags.has(node.localName)) return node.localName;
      if (node.getAttribute('role') === 'img') return 'img';
    }
    return null;
  };
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const offenders = chosen.slice(0, max).map((el) => ({
    element: tool.describe(el),
    cause,
    overflowBy: Math.round(extent(el) - clientWidth),
    exception: exceptionOf(el) as ReflowException | null,
  }));
  return { ...result, offenders, offendersTotal: chosen.length };
};

/** Réduit la fenêtre à 320 × 256 et relève le débordement horizontal (la page reste à 320 px). */
export async function probeReflow(page: Page): Promise<ReflowProbe> {
  await page.setViewportSize(REFLOW_VIEWPORT);
  await installFocusToolIn(page);
  // Deux images d'animation : un script qui recalcule la mise en page à l'image suivant le
  // « resize » passe avant la mesure (fixture resize-script.html, rouge sans attente).
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
  const raw = await page.evaluate(measureReflow, MAX_REFLOW_OFFENDERS);
  return {
    viewport: { ...REFLOW_VIEWPORT },
    ...raw,
    offenders: raw.offenders.map((o) => ({ ...o, element: truncated(o.element) })),
  };
}
