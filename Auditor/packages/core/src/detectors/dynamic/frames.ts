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
