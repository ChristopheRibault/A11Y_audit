import type { DetectorResult, Evidence, Finding } from '../../../model/index.ts';
import { TEXT_SPACING_DETECTOR_ID, TEXT_ZOOM_DETECTOR_ID } from './ids.ts';
import type { TextFitProbe, TextOverflow } from './probe.ts';

export interface TextFitAnalysisOptions {
  kind: 'zoom' | 'spacing';
  /** Référence de la capture pleine page après transformation. */
  screenshotRef?: string;
}

/** Critère, test, détecteur, préfixe des règles et des messages, par transformation. */
const KINDS = {
  zoom: {
    criterion: '10.4',
    test: '10.4.1',
    detector: TEXT_ZOOM_DETECTOR_ID,
    rule: 'text-zoom',
    prefix: 'À 200 % (fenêtre de 640 px),',
  },
  spacing: {
    criterion: '10.12',
    test: '10.12.1',
    detector: TEXT_SPACING_DETECTOR_ID,
    rule: 'text-spacing',
    prefix: 'Avec les espacements de texte agrandis,',
  },
} as const;

const AXIS_LABELS = { vertical: 'en hauteur', horizontal: 'en largeur' } as const;

function message(prefix: string, overflow: TextOverflow, total: string): string {
  const { element, axis, mode, excess } = overflow;
  const who = `le texte de <${element.tag}> « ${element.name || element.selector} »`;
  return mode === 'clip'
    ? `${prefix} ${who} est coupé : ${excess} px masqués ${AXIS_LABELS[axis]} (overflow: hidden)${total}.`
    : `${prefix} ${who} déborde de sa boîte de ${excess} px ${AXIS_LABELS[axis]} : risque de chevauchement${total}.`;
}

/** Relevé → constats 10.4 (zoom) ou 10.12 (espacement), toujours `review`. Pure. */
export function analyzeTextFit(
  probe: TextFitProbe,
  options: TextFitAnalysisOptions,
): DetectorResult {
  const kind = KINDS[options.kind];
  const total =
    probe.overflowsTotal > probe.overflows.length
      ? ` (${probe.overflowsTotal} éléments concernés, ${probe.overflows.length} relevés)`
      : '';
  const findings = probe.overflows.map((overflow): Finding => {
    const evidence: Evidence[] = [
      { kind: 'element', selector: overflow.element.selector, html: overflow.element.html },
      { kind: 'measure', name: 'excédent', value: overflow.excess, unit: 'px', expected: '≤ 1' },
    ];
    if (options.screenshotRef !== undefined) {
      evidence.push({ kind: 'screenshot', ref: options.screenshotRef });
    }
    return {
      criterion: kind.criterion,
      test: kind.test,
      detector: kind.detector,
      ruleId: `${kind.rule}-${overflow.mode === 'clip' ? 'clipped' : 'overflow'}`,
      level: 'review',
      message: message(kind.prefix, overflow, total),
      evidence,
    };
  });
  return { findings, notApplicable: [], warnings: [] };
}
