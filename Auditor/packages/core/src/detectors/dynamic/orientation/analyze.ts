import type { DetectorResult, Evidence, Finding } from '../../../model/index.ts';
import { ORIENTATION_DETECTOR_ID } from './ids.ts';
import type { Orientation, OrientationMeasure, OrientationProbe, RotatedElement } from './probe.ts';

/** Part minimale du texte visible de l'autre orientation. */
export const ORIENTATION_MIN_TEXT_RATIO = 0.5;

export interface OrientationAnalysisOptions {
  screenshotRefs?: Partial<Record<Orientation, string>>;
}

const LABELS = { landscape: 'paysage', portrait: 'portrait' } as const;
const OTHER = { landscape: 'portrait', portrait: 'landscape' } as const;
const BASE = {
  criterion: '13.9',
  test: '13.9.1',
  detector: ORIENTATION_DETECTOR_ID,
  level: 'review',
} as const;

/** « En mode portrait (390 × 844) » */
const where = (orientation: Orientation, { viewport }: OrientationMeasure) =>
  `En mode ${LABELS[orientation]} (${viewport.width} × ${viewport.height})`;

function hiddenText(
  orientation: Orientation,
  probe: OrientationProbe,
  screenshot: Evidence[],
): Finding | null {
  const own = probe[orientation];
  const other = probe[OTHER[orientation]];
  if (own.textLength >= other.textLength * ORIENTATION_MIN_TEXT_RATIO) {
    return null;
  }
  // Arrondi vers le bas : jamais « 50 % » sous le seuil.
  const percent = Math.floor((own.textLength / other.textLength) * 100);
  const shown = own.textExcerpt === '' ? '' : ` Texte affiché : « ${own.textExcerpt} ».`;
  const evidence: Evidence[] = [
    { kind: 'measure', name: 'texte visible', value: percent, unit: '%', expected: '≥ 50' },
  ];
  if (own.textExcerpt !== '') {
    evidence.push({ kind: 'excerpt', label: 'Texte affiché', value: own.textExcerpt });
  }
  return {
    ...BASE,
    ruleId: 'orientation-content-hidden',
    message: `${where(orientation, own)}, le texte visible est réduit à ${percent} % de celui du mode ${LABELS[OTHER[orientation]]} : contenu masqué selon l'orientation.${shown}`,
    evidence: [...evidence, ...screenshot],
  };
}

function rotatedElement(
  orientation: Orientation,
  measure: OrientationMeasure,
  { element, angle }: RotatedElement,
  screenshot: Evidence[],
): Finding {
  const who = ['html', 'body'].includes(element.tag)
    ? `<${element.tag}>`
    : `<${element.tag}> (${element.selector})`;
  return {
    ...BASE,
    ruleId: 'orientation-rotated',
    message: `${where(orientation, measure)}, ${who} est pivoté de ${angle}° : contenu affiché de travers.`,
    evidence: [{ kind: 'element', selector: element.selector, html: element.html }, ...screenshot],
  };
}

/** Relevé → constats 13.9, toujours `review`. Pure. */
export function analyzeOrientation(
  probe: OrientationProbe,
  { screenshotRefs = {} }: OrientationAnalysisOptions = {},
): DetectorResult {
  const findings = (['landscape', 'portrait'] as const).flatMap((orientation) => {
    const ref = screenshotRefs[orientation];
    const screenshot: Evidence[] = ref === undefined ? [] : [{ kind: 'screenshot', ref }];
    const measure = probe[orientation];
    const hidden = hiddenText(orientation, probe, screenshot);
    return [
      ...(hidden === null ? [] : [hidden]),
      ...measure.rotated.map((r) => rotatedElement(orientation, measure, r, screenshot)),
    ];
  });
  const noText = probe.landscape.textLength === 0 && probe.portrait.textLength === 0;
  return {
    findings,
    notApplicable: [],
    warnings: noText ? ['Aucun texte visible dans les deux orientations : 13.9 non mesuré.'] : [],
  };
}
