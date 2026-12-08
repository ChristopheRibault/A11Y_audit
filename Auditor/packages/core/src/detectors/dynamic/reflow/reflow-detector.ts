import type { Detector } from '../../../model/index.ts';
import { analyzeReflow } from './analyze.ts';
import { REFLOW_DETECTOR_ID } from './ids.ts';
import { probeReflow } from './probe.ts';

export const REFLOW_DETECTOR_VERSION = '1.0.0';

/** Nom de la capture pleine page à 320 px dans l'entrepôt du détecteur. */
export const REFLOW_SCREENSHOT_KEY = 'reflow-320.png';

/** Détecteur dynamique : défilement horizontal à 320 px de large (10.11). */
export function createReflowDetector(): Detector {
  return {
    id: REFLOW_DETECTOR_ID,
    version: REFLOW_DETECTOR_VERSION,
    kind: 'dynamic',
    criteria: ['10.11'],
    async run({ page, artifacts }) {
      const probe = await probeReflow(page);
      if (!probe.overflows) return analyzeReflow(probe);
      // Page entière, fenêtre laissée à 320 px : on voit tout ce qui dépasse.
      const png = new Uint8Array(await page.screenshot({ fullPage: true }));
      const screenshotRef = await artifacts.put(REFLOW_SCREENSHOT_KEY, png);
      return analyzeReflow(probe, { screenshotRef });
    },
  };
}
