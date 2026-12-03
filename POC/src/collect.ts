import path from 'node:path';
import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import type { Result } from 'axe-core';
import { EXTRACT_SCRIPT } from './browser-extract.js';
import { runDynamicProbes } from './dynamic/index.js';
import type { Finding, PageData } from './types.js';

export interface CollectOptions {
  /** Active les tests dynamiques (clavier, lien d'évitement, rendu à 320 px). */
  dynamic: boolean;
}

export interface Collected {
  data: PageData;
  violations: Result[];
  incomplete: Result[];
  screenshot: string;
  dynamicFindings: Finding[];
  dynamicWarnings: string[];
}

/** Charge la page dans un vrai navigateur, extrait les données utiles, lance axe-core puis les sondes dynamiques. */
export async function collectPage(
  url: string,
  outDir: string,
  opts: CollectOptions = { dynamic: true },
): Promise<Collected> {
  const browser = await chromium.launch();
  try {
    // axe-core/playwright exige un contexte créé via browser.newContext()
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'fr-FR' });
    const page = await context.newPage();

    await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);

    // 1) Mesures statiques : elles ne modifient pas la page.
    const extracted = (await page.evaluate(EXTRACT_SCRIPT)) as Omit<PageData, 'url'>;

    const axe = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();

    const screenshot = path.join(outDir, 'screenshot.png');
    await page.screenshot({ path: screenshot, fullPage: true });

    // 2) Sondes dynamiques : elles manipulent la page (focus, nouvelle fenêtre), donc en dernier.
    const dynamic = opts.dynamic
      ? await runDynamicProbes(browser, page, url, outDir)
      : { findings: [] as Finding[], warnings: [] as string[] };

    return {
      data: { url, ...extracted },
      violations: axe.violations,
      incomplete: axe.incomplete,
      screenshot,
      dynamicFindings: dynamic.findings,
      dynamicWarnings: dynamic.warnings,
    };
  } finally {
    await browser.close();
  }
}
