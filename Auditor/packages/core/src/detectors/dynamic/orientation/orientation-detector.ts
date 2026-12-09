import type { Detector } from '../../../model/index.ts';
import { analyzeOrientation } from './analyze.ts';
import { ORIENTATION_DETECTOR_ID } from './ids.ts';
import { probeOrientation } from './probe.ts';

export const ORIENTATION_DETECTOR_VERSION = '1.0.0';
export const ORIENTATION_LANDSCAPE_SCREENSHOT_KEY = 'paysage.png';
export const ORIENTATION_PORTRAIT_SCREENSHOT_KEY = 'portrait.png';

/** Détecteur dynamique : contenu consultable en portrait comme en paysage (13.9). */
export function createOrientationDetector(): Detector {
  return {
    id: ORIENTATION_DETECTOR_ID,
    version: ORIENTATION_DETECTOR_VERSION,
    kind: 'dynamic',
    criteria: ['13.9'],
    run: async ({ page, artifacts }) => {
      const { probe, screenshots } = await probeOrientation(page);
      const result = analyzeOrientation(probe);
      if (result.findings.length === 0) return result;
      // Les deux captures, pour comparer les orientations ; chaque constat cite la sienne.
      const landscape = await artifacts.put(
        ORIENTATION_LANDSCAPE_SCREENSHOT_KEY,
        screenshots.landscape,
      );
      const portrait = await artifacts.put(
        ORIENTATION_PORTRAIT_SCREENSHOT_KEY,
        screenshots.portrait,
      );
      return analyzeOrientation(probe, { screenshotRefs: { landscape, portrait } });
    },
  };
}
