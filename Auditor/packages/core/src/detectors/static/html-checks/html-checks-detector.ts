import type { Detector } from '../../../model/index.ts';
import { checkDoctype } from './doctype.ts';
import { HTML_CHECKS_DETECTOR_ID } from './ids.ts';
import {
  extractPlaceholderFields,
  placeholderFindings,
  selectPlaceholderOnly,
} from './placeholder.ts';

export { HTML_CHECKS_DETECTOR_ID } from './ids.ts';

/** Version des contrôles maison : augmentée à chaque changement de leur comportement. */
const HTML_CHECKS_VERSION = '1.0.0';

/**
 * Détecteur des contrôles maison : doctype (8.1, sur l'instantané), champ avec placeholder seul
 * (11.1, dans la page). Couvre 8.1 seulement : le contrôle du placeholder ne vérifie qu'un cas du 11.1.
 */
export function createHtmlChecksDetector(): Detector {
  return {
    id: HTML_CHECKS_DETECTOR_ID,
    version: HTML_CHECKS_VERSION,
    kind: 'static',
    criteria: ['8.1'],
    async run({ page, snapshot }) {
      const fields = selectPlaceholderOnly(await page.evaluate(extractPlaceholderFields));
      return {
        findings: [...checkDoctype(snapshot), ...placeholderFindings(fields)],
        notApplicable: [],
        warnings: [],
      };
    },
  };
}
