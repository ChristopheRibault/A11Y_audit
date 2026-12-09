import type { Page } from 'playwright-core';
import { focusStep, installFocusToolIn, type FocusTarget } from '../focus-tool.ts';

/** Observation sans action après le chargement (ms). */
export const NEW_WINDOW_OBSERVE_MS = 2000;
/** Appuis sur Tab au plus pendant le parcours. */
export const MAX_NEW_WINDOW_PRESSES = 100;
/** Fenêtres relevées au plus ; au-delà, le relevé s'arrête (total gardé). */
export const MAX_NEW_WINDOWS = 10;

/** Fenêtre ouverte sans action de l'utilisateur (spec 2.7 §4.1). */
export interface OpenedWindow {
  /** `load` : pendant le chargement ou l'observation ; `focus` : pendant un appui sur Tab. */
  moment: 'load' | 'focus';
  /** URL de la fenêtre ouverte (about:blank possible). */
  url: string;
  /** Élément qui venait de recevoir le focus (moment `focus`), sinon `null`. */
  element: FocusTarget | null;
}

export interface NewWindowProbe {
  /** 10 au plus, dans l'ordre d'ouverture. */
  windows: OpenedWindow[];
  windowsTotal: number;
}

export interface NewWindowProbeOptions {
  observeMs?: number;
  maxPresses?: number;
}

/** Délai d'attente d'une fenêtre annoncée par un appel de `window.open` (ms). */
const ANNOUNCED_WINDOW_TIMEOUT_MS = 2000;

/** Exécuté dans la page : compte les appels de `window.open` (une fois par page). */
const countWindowOpens = (): void => {
  const w = window as unknown as { __a11yOpens?: number };
  if (w.__a11yOpens !== undefined) return;
  w.__a11yOpens = 0;
  const original = window.open.bind(window);
  window.open = (...args: Parameters<typeof window.open>) => {
    w.__a11yOpens = (w.__a11yOpens ?? 0) + 1;
    return original(...args);
  };
};

/** Exécuté dans la page : nombre d'appels de `window.open` depuis l'installation. */
const readWindowOpens = (): number =>
  (window as unknown as { __a11yOpens?: number }).__a11yOpens ?? 0;

/** Fenêtres reçues, relevées et fermées. */
interface Watch {
  page: Page;
  /** Fenêtres signalées par l'événement `popup`, pas encore relevées. */
  queue: Page[];
  handled: Set<Page>;
  windows: OpenedWindow[];
  total: number;
}

/** Relève une fenêtre (une seule fois), puis la ferme. */
async function record(
  watch: Watch,
  popup: Page,
  moment: OpenedWindow['moment'],
  element: FocusTarget | null,
): Promise<void> {
  // Une fenêtre ouverte entre la pose de l'écoute et le relevé initial arrive par les deux voies.
  if (watch.handled.has(popup)) return;
  watch.handled.add(popup);
  watch.total++;
  // L'URL n'est connue qu'une fois la navigation de la fenêtre engagée.
  await popup
    .waitForLoadState('domcontentloaded', { timeout: ANNOUNCED_WINDOW_TIMEOUT_MS })
    .catch(() => undefined);
  if (watch.windows.length < MAX_NEW_WINDOWS) {
    watch.windows.push({ moment, url: popup.url(), element });
  }
  await popup.close().catch(() => undefined);
}

/** Relève les fenêtres en attente. */
async function drain(
  watch: Watch,
  moment: OpenedWindow['moment'],
  element: FocusTarget | null,
): Promise<void> {
  for (let popup = watch.queue.shift(); popup !== undefined; popup = watch.queue.shift()) {
    // Séquentiel par nature (S9382 sans objet) : chaque fenêtre est relevée puis fermée.
    await record(watch, popup, moment, element); // NOSONAR
  }
}

/** Attend que `count` fenêtres annoncées soient arrivées (ou le délai). */
async function awaitAnnounced(watch: Watch, count: number): Promise<void> {
  const deadline = Date.now() + ANNOUNCED_WINDOW_TIMEOUT_MS;
  while (watch.queue.length < count && Date.now() < deadline) {
    // Séquentiel par nature (S9382 sans objet) : on attend la fenêtre suivante.
    await watch.page // NOSONAR
      .waitForEvent('popup', { timeout: deadline - Date.now() })
      .catch(() => undefined);
  }
}

/** Fenêtres déjà ouvertes par la page à l'arrivée du détecteur (pendant le chargement). */
async function openedDuringLoad(page: Page): Promise<Page[]> {
  const others = page
    .context()
    .pages()
    .filter((other) => other !== page);
  const openers = await Promise.all(others.map((other) => other.opener()));
  return others.filter((_, index) => openers[index] === page);
}

/** Parcours à Tab : une fenêtre ouverte pendant un appui est attribuée à l'élément qui vient d'avoir le focus. */
async function walkForWindows(watch: Watch, maxPresses: number): Promise<void> {
  const { page } = watch;
  const seen = new Set<number>();
  let previousWasBody = false;
  let opens = await page.evaluate(readWindowOpens);
  for (let presses = 0; presses < maxPresses && watch.total < MAX_NEW_WINDOWS; presses++) {
    // Séquentiel par nature (S9382 sans objet) : chaque appui dépend de l'état laissé par le précédent.
    await page.keyboard.press('Tab'); // NOSONAR
    const { active } = await focusStep(page); // NOSONAR
    const now = await page.evaluate(readWindowOpens); // NOSONAR
    // focusStep renvoie des extraits déjà tronqués.
    const element = active === 'body' ? null : active;
    await awaitAnnounced(watch, now - opens); // NOSONAR
    opens = now;
    await drain(watch, 'focus', element); // NOSONAR
    if (active === 'body') {
      // Rien de focalisable : inutile d'aller jusqu'au plafond d'appuis.
      if (previousWasBody && seen.size === 0) return;
      previousWasBody = true;
      continue;
    }
    previousWasBody = false;
    if (seen.has(active.uid)) return;
    seen.add(active.uid);
  }
}

/** Fenêtres ouvertes au chargement, pendant l'observation, puis à la prise de focus (spec 2.7 §4.1). */
export async function probeNewWindows(
  page: Page,
  {
    observeMs = NEW_WINDOW_OBSERVE_MS,
    maxPresses = MAX_NEW_WINDOW_PRESSES,
  }: NewWindowProbeOptions = {},
): Promise<NewWindowProbe> {
  const watch: Watch = { page, queue: [], handled: new Set(), windows: [], total: 0 };
  const onPopup = (popup: Page) => {
    watch.queue.push(popup);
  };
  page.on('popup', onPopup);
  try {
    watch.queue.unshift(...(await openedDuringLoad(page)));
    await page.waitForTimeout(observeMs);
    await drain(watch, 'load', null);
    await installFocusToolIn(page);
    await page.evaluate(countWindowOpens);
    await walkForWindows(watch, maxPresses);
    // Fenêtres arrivées après le dernier appui, ou au-delà du plafond : comptées et fermées.
    await drain(watch, 'focus', null);
  } finally {
    page.off('popup', onPopup);
  }
  return { windows: watch.windows, windowsTotal: watch.total };
}
