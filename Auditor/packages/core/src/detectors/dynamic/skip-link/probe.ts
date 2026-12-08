import type { Page } from 'playwright-core';
import {
  focusStep,
  installFocusToolIn,
  truncated,
  type FocusTarget,
  type FocusTool,
} from '../focus-tool.ts';

/** Appuis sur Tab pour trouver le lien d'évitement parmi les premiers éléments atteints. */
export const SKIP_LINK_WINDOW = 5;

/** Relation entre la cible du lien et la zone de contenu principal (`main`, `[role=main]`). */
export type TargetVsMain = 'is' | 'contains' | 'inside' | 'unrelated' | 'no-main';

/** Lien vers un fragment de la même page, relevé quand il a le focus. */
export interface SkipLinkCandidate {
  link: FocusTarget;
  /** Fragment décodé, sans « # ». */
  fragment: string;
  visibleOnFocus: boolean;
  /** `null` : aucune cible dans la page. */
  target: FocusTarget | null;
  /** `null` si pas de cible. */
  targetVsMain: TargetVsMain | null;
}

export interface SkipLinkProbe {
  /** Éléments atteints, dans l'ordre, sans doublon (au plus `SKIP_LINK_WINDOW`). */
  reached: FocusTarget[];
  candidates: SkipLinkCandidate[];
  /** Indice du lien examiné dans `candidates`. */
  chosen: number | null;
  /**
   * Après Entrée sur le lien puis Tab ; `null` si pas de cible. `body` (plus rien de focalisable après
   * la cible) compte comme « après ».
   */
  activation:
    | { next: FocusTarget; position: 'inside' | 'after' | 'before' }
    | { next: 'body'; position: 'after' }
    | null;
}

/** Nom d'un lien qui évoque le contenu principal. */
const CONTENT_NAME = /contenu|content|principal|main/i;

/** Lien examiné : le premier dont le nom évoque le contenu, sinon le premier. Pure. */
export function chooseSkipLink(candidates: readonly SkipLinkCandidate[]): number | null {
  if (candidates.length === 0) return null;
  const byName = candidates.findIndex((c) => CONTENT_NAME.test(c.link.name));
  return byName === -1 ? 0 : byName;
}

/** Relevé d'un lien dans la page, sans le lien lui-même (déjà décrit par le parcours). */
type LinkInspection = Omit<SkipLinkCandidate, 'link'>;

/**
 * Exécuté dans la page, quand le lien `uid` a le focus : lien vers un fragment de la même page ?
 * Si oui : visibilité, cible, relation à la zone principale. Autonome (outil `__a11yFocus` requis).
 */
function inspectLink(uid: number): LinkInspection | null {
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const link = tool.elementOf(uid);
  if (!(link instanceof HTMLAnchorElement) || !link.hasAttribute('href')) return null;
  const url = new URL(link.href);
  const here = new URL(location.href);
  const hash = url.hash;
  url.hash = '';
  here.hash = '';
  // `href="#"` seul donne un fragment vide.
  if (hash === '' || url.href !== here.href) return null;

  let fragment = hash.slice(1);
  try {
    fragment = decodeURIComponent(fragment);
  } catch {
    // Fragment mal encodé : gardé tel quel.
  }
  const rect = link.getBoundingClientRect();
  const visibleOnFocus =
    link.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    rect.width >= 2 &&
    rect.height >= 2 &&
    rect.right > 0 &&
    rect.bottom > 0 &&
    rect.left < window.innerWidth &&
    rect.top < window.innerHeight;

  const target =
    document.getElementById(fragment) ??
    Array.from(document.getElementsByName(fragment)).find((el) => el.localName === 'a') ??
    null;
  if (target === null) return { fragment, visibleOnFocus, target: null, targetVsMain: null };

  const main = document.querySelector('main, [role="main"]');
  let targetVsMain: TargetVsMain;
  if (main === null) targetVsMain = 'no-main';
  else if (target === main) targetVsMain = 'is';
  else if (target.contains(main)) targetVsMain = 'contains';
  else if (main.contains(target)) targetVsMain = 'inside';
  else targetVsMain = 'unrelated';
  return { fragment, visibleOnFocus, target: tool.describe(target), targetVsMain };
}

/** Exécuté dans la page : position de l'élément `nextUid` par rapport à la cible `targetUid`. */
function positionAfterTarget([targetUid, nextUid]: [number, number]):
  'inside' | 'after' | 'before' {
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const target = tool.elementOf(targetUid);
  const next = tool.elementOf(nextUid);
  if (target === undefined || next === undefined) return 'before';
  if (target.contains(next)) return 'inside';
  return target.compareDocumentPosition(next) & Node.DOCUMENT_POSITION_FOLLOWING
    ? 'after'
    : 'before';
}

/** Cherche et éprouve le lien d'évitement au clavier. Page propre requise. */
export async function probeSkipLink(page: Page): Promise<SkipLinkProbe> {
  await installFocusToolIn(page);
  const reached: FocusTarget[] = [];
  const candidates: SkipLinkCandidate[] = [];
  // Séquentiel par nature (S9382 sans objet) : chaque appui dépend de l'état laissé par le précédent.
  for (let press = 0; press < SKIP_LINK_WINDOW; press++) {
    await page.keyboard.press('Tab'); // NOSONAR
    const { active } = await focusStep(page); // NOSONAR
    if (active === 'body' || reached.some((t) => t.uid === active.uid)) continue;
    reached.push(active);
    // Relevé pendant que le lien a le focus reçu par Tab : conditions réelles de :focus.
    const inspection = await page.evaluate(inspectLink, active.uid); // NOSONAR
    if (inspection !== null) {
      const target = inspection.target === null ? null : truncated(inspection.target);
      candidates.push({ link: active, ...inspection, target });
    }
  }

  const chosen = chooseSkipLink(candidates);
  const link = chosen === null ? undefined : candidates[chosen];
  if (link?.target == null) return { reached, candidates, chosen, activation: null };

  // Focus rendu au lien, activation au clavier, puis l'appui suivant sur Tab.
  await page.evaluate(
    (uid) =>
      (
        (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus.elementOf(uid) as
          HTMLElement | undefined
      )?.focus(),
    link.link.uid,
  );
  await page.keyboard.press('Enter');
  await page.keyboard.press('Tab');
  const { active: next } = await focusStep(page);
  if (next === 'body')
    return { reached, candidates, chosen, activation: { next, position: 'after' } };
  const position = await page.evaluate(positionAfterTarget, [link.target.uid, next.uid] as [
    number,
    number,
  ]);
  return { reached, candidates, chosen, activation: { next, position } };
}
