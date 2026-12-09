import type { Page } from 'playwright-core';
import { installFocusToolIn, truncated, type FocusTarget, type FocusTool } from '../focus-tool.ts';

/** Observation sans action après le rechargement (ms). */
export const AUTOPLAY_OBSERVE_MS = 2000;

/** Son dont la lecture est demandée sans action de l'utilisateur (spec 2.7 §4.3). */
export interface AutoplayCandidate {
  /** `null` pour un élément hors du DOM (`new Audio()`). */
  element: FocusTarget | null;
  src: string;
  /** `attribute` : attribut `autoplay` (prioritaire) ; `script` : `play()` appelé. */
  trigger: 'attribute' | 'script';
  muted: boolean;
  volume: number;
  loop: boolean;
  /** Secondes ; `null` si inconnue ; `Infinity` pour un direct. */
  duration: number | null;
  /** Contrôles natifs : attribut `controls` et élément visible. */
  controls: boolean;
}

export interface AutoplayProbe {
  candidates: AutoplayCandidate[];
}

export interface AutoplayProbeOptions {
  observeMs?: number;
}

/**
 * Installé avant les scripts de la page (`addInitScript`) : note chaque élément dont `play()` est
 * appelé, même hors du DOM (`new Audio()`), puis fait l'appel d'origine.
 */
const recordPlays = (): void => {
  const w = window as unknown as { __a11yPlays?: HTMLMediaElement[] };
  if (w.__a11yPlays !== undefined) return;
  const plays: HTMLMediaElement[] = [];
  w.__a11yPlays = plays;
  // Méthode d'origine, appelée avec l'élément pour `this`.
  const original: (this: HTMLMediaElement) => Promise<void> = Reflect.get(
    HTMLMediaElement.prototype,
    'play',
  );
  // `function` et non fonction fléchée : l'élément est `this`.
  HTMLMediaElement.prototype.play = function play(this: HTMLMediaElement) {
    plays.push(this);
    return original.call(this);
  };
};

/** Exécuté dans la page : candidats (attribut `autoplay`, puis appels de `play()`), décrits. */
const collectCandidates = (): AutoplayCandidate[] => {
  const tool = (window as unknown as { __a11yFocus: FocusTool }).__a11yFocus;
  const plays = (window as unknown as { __a11yPlays?: HTMLMediaElement[] }).__a11yPlays ?? [];
  const roots: (Document | ShadowRoot)[] = [document];
  const media: HTMLMediaElement[] = [];
  // Les racines trouvées en cours de route sont parcourues à leur tour.
  for (const root of roots) {
    for (const el of Array.from(root.querySelectorAll('*'))) {
      if (el instanceof HTMLMediaElement && el.autoplay) media.push(el);
      if (el.shadowRoot !== null) roots.push(el.shadowRoot);
    }
  }
  const listed = new Map<HTMLMediaElement, AutoplayCandidate['trigger']>();
  for (const el of media) listed.set(el, 'attribute');
  for (const el of plays) if (!listed.has(el)) listed.set(el, 'script');
  return Array.from(listed, ([el, trigger]) => ({
    element: el.isConnected ? tool.describe(el) : null,
    src: el.currentSrc,
    trigger,
    muted: el.muted,
    volume: el.volume,
    loop: el.loop,
    duration: Number.isNaN(el.duration) ? null : el.duration,
    controls: el.controls && el.isConnected && el.checkVisibility(),
  }));
};

/** Relevé installé avant la page, rechargement, observation (spec 2.7 §4.3). */
export async function probeAutoplay(
  page: Page,
  { observeMs = AUTOPLAY_OBSERVE_MS }: AutoplayProbeOptions = {},
): Promise<AutoplayProbe> {
  await page.addInitScript(recordPlays);
  await page.reload();
  // Le temps que les sons demandés au chargement soient lancés et leurs métadonnées (durée) chargées.
  await page.waitForTimeout(observeMs);
  await installFocusToolIn(page);
  const candidates = await page.evaluate(collectCandidates);
  return {
    candidates: candidates.map((c) => ({
      ...c,
      element: c.element === null ? null : truncated(c.element),
    })),
  };
}
