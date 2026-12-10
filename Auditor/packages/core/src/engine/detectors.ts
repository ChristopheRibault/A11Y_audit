import { createAiTextDetectors } from '../detectors/ai/text/index.ts';
import { createAutoplayDetector } from '../detectors/dynamic/autoplay/index.ts';
import { createFocusVisibleDetector } from '../detectors/dynamic/focus-visible/index.ts';
import { createKeyboardDetector } from '../detectors/dynamic/keyboard/index.ts';
import { createNewWindowDetector } from '../detectors/dynamic/new-window/index.ts';
import { createOrientationDetector } from '../detectors/dynamic/orientation/index.ts';
import { createReflowDetector } from '../detectors/dynamic/reflow/index.ts';
import { createSkipLinkDetector } from '../detectors/dynamic/skip-link/index.ts';
import {
  createTextSpacingDetector,
  createTextZoomDetector,
} from '../detectors/dynamic/text-fit/index.ts';
import { createSiteConsistencyDetector } from '../detectors/sample/site-consistency/index.ts';
import { createAxeDetector } from '../detectors/static/axe/index.ts';
import { createDomInventoryDetector } from '../detectors/static/dom-inventory/index.ts';
import { createHtmlChecksDetector } from '../detectors/static/html-checks/index.ts';
import { createNuHtmlDetector } from '../detectors/static/nu-html/index.ts';
import type { Detector } from '../model/index.ts';
import type { SampleDetector } from '../sample/index.ts';
import type { AiSetup } from './ai-setup.ts';

/** Détecteurs de page lancés par la CLI et par l'application (spec 5.2, §3). */
export function createStandardDetectors(ai: AiSetup): Detector[] {
  return [
    createAxeDetector(),
    createHtmlChecksDetector(),
    createNuHtmlDetector(),
    createDomInventoryDetector(),
    createKeyboardDetector(),
    createSkipLinkDetector(),
    createReflowDetector(),
    createFocusVisibleDetector(),
    createTextZoomDetector(),
    createTextSpacingDetector(),
    createNewWindowDetector(),
    createOrientationDetector(),
    createAutoplayDetector(),
    // Les détecteurs IA passent après les autres (orchestrateur : static, dynamic, ai).
    ...(ai.kind === 'enabled' ? createAiTextDetectors({ gateway: ai.gateway }) : []),
  ];
}

/** Détecteurs d'échantillon (comparaison des pages). */
export function createStandardSampleDetectors(): SampleDetector[] {
  return [createSiteConsistencyDetector()];
}
