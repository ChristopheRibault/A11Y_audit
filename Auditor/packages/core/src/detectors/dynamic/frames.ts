import type { Page } from 'playwright-core';

/** Attend deux images d'animation : gestionnaires de « resize » et mise en page exécutés. */
export async function afterTwoFrames(page: Page): Promise<void> {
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
}

/**
 * Attend la fin des animations et transitions de durée finie en cours dans la page (racines
 * fantômes comprises), `maxMs` au plus ; une animation sans fin n'est pas attendue (spec 2.8 §9).
 */
export async function afterAnimations(page: Page, maxMs: number): Promise<void> {
  await page.evaluate(
    (max) =>
      new Promise<void>((resolve) => {
        const finite = document
          .getAnimations()
          .filter((a) => Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity));
        setTimeout(resolve, max);
        void Promise.all(finite.map((a) => a.finished.catch(() => undefined))).then(() => {
          resolve();
        });
      }),
    maxMs,
  );
}
