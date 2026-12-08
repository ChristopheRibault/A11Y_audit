import type { Page } from 'playwright-core';
import {
  focusSetup,
  focusStep,
  installFocusToolIn,
  type FocusTarget,
  type KeyPress,
} from '../focus-tool.ts';

export type { FocusTarget, KeyPress } from '../focus-tool.ts';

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

/** Le focus quitte-t-il `at` par Maj+Tab, puis (sinon) par Échap suivi de Tab ? */
async function tryExits(
  page: Page,
  at: FocusTarget,
): Promise<{ shiftTabExits: boolean; escapeExits: boolean | null }> {
  const leaves = async () => {
    const { active } = await focusStep(page);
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
  await installFocusToolIn(page);
  const setup = await focusSetup(page);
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

  // Séquentiel par nature (S9382 sans objet) : chaque appui dépend de l'état laissé par le précédent.
  while (presses.length < limit) {
    await page.keyboard.press('Tab'); // NOSONAR
    const press = await focusStep(page); // NOSONAR
    presses.push(press);
    const decision = advance(state, press.active);
    if (decision === undefined) continue;
    if (decision.kind === 'stuck' || decision.kind === 'loop')
      await options.onTrap?.(decision.kind); // NOSONAR
    end =
      decision.kind === 'stuck'
        ? { ...decision, ...(await tryExits(page, decision.at)) } // NOSONAR
        : decision;
    break;
  }

  return { ...setup, presses, end };
}
