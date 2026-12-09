import type { Page } from 'playwright-core';
import { describe, expect, it } from 'vitest';
import { useFixture } from '../../test-support/browser/open-fixture.ts';
import { afterAnimations } from './frames.ts';

/** Éteint un paragraphe (lance sa transition d'opacité). */
async function fadeOut(page: Page, id: string): Promise<void> {
  await page.evaluate((target) => {
    document.getElementById(target)?.classList.add('eteint');
  }, id);
}

/** Animations encore en cours dans la page, hors animations sans fin. */
const runningFinite = (page: Page) =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter(
          (a) =>
            a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime),
        ).length,
  );

describe('afterAnimations (spec 2.8 §9)', () => {
  it('attend la fin d’une transition en cours', async () => {
    const { page } = await useFixture('frames/animations.html');
    await fadeOut(page, 'fondu');
    expect(await runningFinite(page)).toBe(1);
    const start = Date.now();
    await afterAnimations(page, 2000);
    expect(Date.now() - start).toBeGreaterThanOrEqual(200);
    expect(await runningFinite(page)).toBe(0);
    expect(
      await page.evaluate(
        () => getComputedStyle(document.getElementById('fondu') as Element).opacity,
      ),
    ).toBe('0');
  });

  it('n’attend pas une animation sans fin', async () => {
    const { page } = await useFixture('frames/animations.html');
    const start = Date.now();
    await afterAnimations(page, 2000);
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('transition plus longue que le plafond : rend la main au plafond', async () => {
    const { page } = await useFixture('frames/animations.html');
    await fadeOut(page, 'lent');
    const start = Date.now();
    await afterAnimations(page, 500);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeGreaterThanOrEqual(450);
    expect(elapsed).toBeLessThan(2000);
    expect(await runningFinite(page)).toBe(1);
  });
});
