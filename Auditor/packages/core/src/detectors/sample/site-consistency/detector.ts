import type { SampleDetector } from '../../../sample/sample-detector.ts';
import { analyzeSiteConsistency } from './analyze.ts';
import { collectSiteFeatures, type SiteFeatures } from './features.ts';
import { SITE_CONSISTENCY_DETECTOR_ID, SITE_CONSISTENCY_DETECTOR_VERSION } from './ids.ts';

export { SITE_CONSISTENCY_DETECTOR_ID, SITE_CONSISTENCY_DETECTOR_VERSION } from './ids.ts';

/** Détecteur d'échantillon des critères inter-pages : 11.3, 12.1, 12.2, 12.4, 12.5. */
export function createSiteConsistencyDetector(): SampleDetector<SiteFeatures> {
  return {
    id: SITE_CONSISTENCY_DETECTOR_ID,
    version: SITE_CONSISTENCY_DETECTOR_VERSION,
    criteria: ['11.3', '12.1', '12.2', '12.4', '12.5'],
    collect: (ctx) => collectSiteFeatures(ctx.page),
    analyze: analyzeSiteConsistency,
  };
}
