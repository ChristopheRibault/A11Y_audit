import type { Detector } from '../../../model/index.ts';
import { analyzeKeyboardWalk } from './analyze.ts';
import { KEYBOARD_DETECTOR_ID } from './ids.ts';
import { walkKeyboard } from './walk.ts';

export const KEYBOARD_DETECTOR_VERSION = '1.0.0';

const SCREENSHOT_KEYS = { stuck: 'piege.png', loop: 'boucle.png' } as const;

/** Détecteur dynamique : parcours au clavier, pièges (12.9) et éléments non atteints (7.3, indicatifs). */
export function createKeyboardDetector(): Detector {
  return {
    id: KEYBOARD_DETECTOR_ID,
    version: KEYBOARD_DETECTOR_VERSION,
    kind: 'dynamic',
    criteria: ['12.9'],
    async run({ page, artifacts }) {
      let screenshotRef: string | undefined;
      const walk = await walkKeyboard(page, {
        // Capture de la fenêtre (pas de la page entière) : on voit où est le focus.
        onTrap: async (kind) => {
          const png = new Uint8Array(await page.screenshot());
          screenshotRef = await artifacts.put(SCREENSHOT_KEYS[kind], png);
        },
      });
      return analyzeKeyboardWalk(walk, screenshotRef === undefined ? {} : { screenshotRef });
    },
  };
}
