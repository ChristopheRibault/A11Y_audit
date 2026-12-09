import type { Detector } from '../../../model/index.ts';
import { analyzeFocusVisibility, FOCUS_FINDING_ORDER } from './analyze.ts';
import { FOCUS_VISIBLE_DETECTOR_ID } from './ids.ts';
import { probeFocusVisibility } from './probe.ts';

export const FOCUS_VISIBLE_DETECTOR_VERSION = '1.1.0';

/** Détecteur dynamique : prise de focus visible (10.7). */
export function createFocusVisibleDetector(): Detector {
  return {
    id: FOCUS_VISIBLE_DETECTOR_ID,
    version: FOCUS_VISIBLE_DETECTOR_VERSION,
    kind: 'dynamic',
    criteria: ['10.7'],
    async run({ page, artifacts }) {
      const { probe, screenshots } = await probeFocusVisibility(page);
      // Captures numérotées dans l'ordre des constats (focus-1.png, focus-2.png…) : par règle, puis
      // dans l'ordre du parcours.
      const rank = (index: number): number => {
        const outcome = probe.checks[index]?.outcome;
        return FOCUS_FINDING_ORDER.findIndex((o) => o === outcome);
      };
      const ordered = [...screenshots].sort(([a], [b]) => rank(a) - rank(b) || a - b);
      const screenshotRefs = new Map<number, string>();
      for (const [index, png] of ordered) {
        screenshotRefs.set(index, await artifacts.put(`focus-${screenshotRefs.size + 1}.png`, png));
      }
      return analyzeFocusVisibility(probe, { screenshotRefs });
    },
  };
}
