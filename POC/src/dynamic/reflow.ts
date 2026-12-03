import path from 'node:path';
import type { Browser } from 'playwright';
import type { Finding } from '../types.js';
import { REFLOW_SCRIPT } from './browser-scripts.js';
import type { ProbeResult } from './types.js';

interface ReflowMeasure {
  vw: number;
  sw: number;
  overflow: boolean;
  roots: { tag: string; selector: string; right: number; text: string }[];
  rootCount: number;
}

/** Contenus pour lesquels un défilement horizontal peut être admis (cas particuliers du critère). */
const EXCEPTION_TAGS = new Set(['table', 'img', 'picture', 'svg', 'canvas', 'video', 'iframe', 'object', 'embed', 'pre', 'code', 'map']);

/** Critère 10.11 : la page est rechargée dans une fenêtre de 320 px de large, on mesure le défilement horizontal. */
export async function probeReflow(browser: Browser, url: string, outDir: string): Promise<ProbeResult> {
  const context = await browser.newContext({ viewport: { width: 320, height: 800 }, locale: 'fr-FR' });
  try {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'load', timeout: 45_000 });
    await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);

    const m = (await page.evaluate(REFLOW_SCRIPT)) as ReflowMeasure;
    if (!m.overflow) return { findings: [], warnings: [] };

    const evidence = 'reflow-320.png';
    await page.screenshot({ path: path.join(outDir, evidence), fullPage: true });

    const onlyExceptions = m.roots.length > 0 && m.roots.every((r) => EXCEPTION_TAGS.has(r.tag));
    const list = m.roots.map((r) => `<${r.tag}> ${r.selector} (bord droit à ${r.right} px)`).join(' ; ');

    const finding: Finding = {
      id: 'dyn-reflow-1',
      criterion: '10.11',
      source: 'dynamic',
      level: onlyExceptions ? 'review' : 'certain',
      status: onlyExceptions ? 'a_verifier' : 'non_conforme',
      message: `Défilement horizontal à 320 px de large : la page fait ${m.sw} px pour une fenêtre de ${m.vw} px.`,
      selector: m.roots[0]?.selector,
      reason:
        (m.rootCount > 0 ? `Éléments qui dépassent : ${list}. ` : 'Aucun élément fautif identifié précisément. ') +
        (onlyExceptions
          ? 'Ces types de contenu (tableaux, images, code…) peuvent justifier un défilement horizontal : à vérifier avec le référentiel.'
          : 'Les contenus doivent pouvoir se réorganiser sans défilement horizontal.'),
      recommendation:
        'Utiliser des unités relatives, max-width: 100%, flexbox/grid avec retour à la ligne ; éviter les largeurs fixes en px.',
      evidence,
    };
    return { findings: [finding], warnings: [] };
  } finally {
    await context.close();
  }
}
