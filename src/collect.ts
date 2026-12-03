import path from 'node:path';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import type { Result } from 'axe-core';
import { EXTRACT_SCRIPT } from './browser-extract.js';
import type { PageData } from './types.js';

export interface Collected {
  data: PageData;
  violations: Result[];
  incomplete: Result[];
  screenshot: string;
}

/** Charge la page dans un vrai navigateur, extrait les données utiles et lance axe-core. */
export async function collectPage(url: string, outDir: string): Promise<Collected> {
  const browser = await chromium.launch();
  try {
    // axe-core/playwright exige un contexte créé via browser.newContext()
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'fr-FR' });
    const page = await context.newPage();

    await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);

    const extracted = (await page.evaluate(EXTRACT_SCRIPT)) as Omit<PageData, 'url'>;

    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();

    const screenshot = path.join(outDir, 'screenshot.png');
    await page.screenshot({ path: screenshot, fullPage: true });

    return {
      data: { url, ...extracted },
      violations: axe.violations,
      incomplete: axe.incomplete,
      screenshot,
    };
  } finally {
    await browser.close();
  }
}
