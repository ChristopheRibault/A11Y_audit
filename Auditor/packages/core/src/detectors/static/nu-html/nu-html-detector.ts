import type { Detector } from '../../../model/index.ts';
import { NU_HTML_DETECTOR_ID, nuResultsToDetectorResult } from './convert.ts';
import { runNuHtml, VNU_VERSION } from './run-nu-html.ts';

export interface NuHtmlDetectorOptions {
  /** Commande Java. Défaut : `java`. */
  javaPath?: string;
  /** Constats au plus. Défaut : 100. */
  maxFindings?: number;
}

const DEFAULT_MAX_FINDINGS = 100;

/**
 * Détecteur Nu Html Checker : valide en local le DOM rendu de l'instantané (code source généré, critère 8.2).
 * Échoue si Java manque ou si le validateur ne peut pas travailler : le 8.2 reste alors « non évalué ».
 */
export function createNuHtmlDetector(options: NuHtmlDetectorOptions = {}): Detector {
  const { javaPath, maxFindings = DEFAULT_MAX_FINDINGS } = options;
  return {
    id: NU_HTML_DETECTOR_ID,
    version: VNU_VERSION,
    kind: 'static',
    criteria: ['8.2'],
    async run({ snapshot }) {
      const raw = await runNuHtml(snapshot.dom, javaPath === undefined ? {} : { javaPath });
      return nuResultsToDetectorResult(raw, {
        doctype: snapshot.doctype,
        maxFindings,
        expectedVersion: VNU_VERSION,
      });
    },
  };
}
