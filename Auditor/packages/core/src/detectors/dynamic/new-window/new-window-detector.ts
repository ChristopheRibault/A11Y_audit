import type { Detector } from '../../../model/index.ts';
import { analyzeNewWindows } from './analyze.ts';
import { NEW_WINDOW_DETECTOR_ID } from './ids.ts';
import { probeNewWindows } from './probe.ts';

export const NEW_WINDOW_DETECTOR_VERSION = '1.0.0';

/** Détecteur dynamique : nouvelle fenêtre ouverte sans action de l'utilisateur (13.2). */
export function createNewWindowDetector(): Detector {
  return {
    id: NEW_WINDOW_DETECTOR_ID,
    version: NEW_WINDOW_DETECTOR_VERSION,
    kind: 'dynamic',
    criteria: ['13.2'],
    run: async ({ page }) => analyzeNewWindows(await probeNewWindows(page)),
  };
}
