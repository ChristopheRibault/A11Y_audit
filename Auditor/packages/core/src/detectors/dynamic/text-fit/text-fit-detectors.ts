import type { Detector, DetectorContext } from '../../../model/index.ts';
import { analyzeTextFit } from './analyze.ts';
import { TEXT_SPACING_DETECTOR_ID, TEXT_ZOOM_DETECTOR_ID } from './ids.ts';
import { probeTextSpacing, probeTextZoom, type TextFitProbe } from './probe.ts';

export const TEXT_FIT_DETECTOR_VERSION = '1.0.0';

/** Capture pleine page après transformation, dans l'entrepôt de chaque détecteur. */
export const TEXT_ZOOM_SCREENSHOT_KEY = 'zoom-200.png';
export const TEXT_SPACING_SCREENSHOT_KEY = 'espacement.png';

/** Relevé, capture pleine page de la page transformée s'il y a des constats, analyse. */
async function runTextFit(
  { page, artifacts }: DetectorContext,
  probe: TextFitProbe,
  kind: 'zoom' | 'spacing',
  screenshotKey: string,
) {
  if (probe.overflows.length === 0) return analyzeTextFit(probe, { kind });
  const png = new Uint8Array(await page.screenshot({ fullPage: true }));
  const screenshotRef = await artifacts.put(screenshotKey, png);
  return analyzeTextFit(probe, { kind, screenshotRef });
}

/** Détecteur dynamique : texte coupé ou débordant à 200 % (10.4). */
export function createTextZoomDetector(): Detector {
  return {
    id: TEXT_ZOOM_DETECTOR_ID,
    version: TEXT_FIT_DETECTOR_VERSION,
    kind: 'dynamic',
    criteria: ['10.4'],
    run: async (ctx) =>
      runTextFit(ctx, await probeTextZoom(ctx.page), 'zoom', TEXT_ZOOM_SCREENSHOT_KEY),
  };
}

/** Détecteur dynamique : texte coupé ou débordant avec les espacements agrandis (10.12). */
export function createTextSpacingDetector(): Detector {
  return {
    id: TEXT_SPACING_DETECTOR_ID,
    version: TEXT_FIT_DETECTOR_VERSION,
    kind: 'dynamic',
    criteria: ['10.12'],
    run: async (ctx) =>
      runTextFit(ctx, await probeTextSpacing(ctx.page), 'spacing', TEXT_SPACING_SCREENSHOT_KEY),
  };
}
