import type { Detector } from '../../../model/index.ts';
import { analyzeSkipLink } from './analyze.ts';
import { SKIP_LINK_DETECTOR_ID } from './ids.ts';
import { probeSkipLink } from './probe.ts';

export const SKIP_LINK_DETECTOR_VERSION = '1.0.0';

/** Détecteur dynamique : lien d'évitement ou d'accès rapide au contenu principal (12.7). */
export function createSkipLinkDetector(): Detector {
  return {
    id: SKIP_LINK_DETECTOR_ID,
    version: SKIP_LINK_DETECTOR_VERSION,
    kind: 'dynamic',
    criteria: ['12.7'],
    run: async ({ page }) => analyzeSkipLink(await probeSkipLink(page)),
  };
}
