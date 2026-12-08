import type { DetectorResult, Evidence, Finding } from '../../../model/index.ts';
import type { FocusTarget } from '../focus-tool.ts';
import { FOCUS_VISIBLE_DETECTOR_ID } from './ids.ts';
import type { FocusCheck, FocusVisibilityProbe } from './probe.ts';

/** Constats relevés au plus par règle. */
export const MAX_FOCUS_FINDINGS = 10;

export interface FocusVisibilityAnalysisOptions {
  /** Références des captures avec focus, par indice dans `checks`. */
  screenshotRefs?: ReadonlyMap<number, string>;
}

const designation = (t: FocusTarget): string => `<${t.tag}> « ${t.name || t.selector} »`;

/** Constats d'une règle : 10 au plus, chaque message citant le total au-delà. */
function ruleFindings(
  probe: FocusVisibilityProbe,
  outcome: Exclude<FocusCheck['outcome'], 'visible'>,
  options: FocusVisibilityAnalysisOptions,
): Finding[] {
  const concerned = probe.checks.flatMap((check, index) =>
    check.outcome === outcome ? [{ element: check.element, index }] : [],
  );
  const total =
    concerned.length > MAX_FOCUS_FINDINGS
      ? ` (${concerned.length} éléments concernés, ${MAX_FOCUS_FINDINGS} relevés)`
      : '';
  return concerned.slice(0, MAX_FOCUS_FINDINGS).map(({ element, index }) => {
    const evidence: Evidence[] = [
      { kind: 'element', selector: element.selector, html: element.html },
    ];
    const ref = options.screenshotRefs?.get(index);
    if (ref !== undefined) evidence.push({ kind: 'screenshot', ref });
    const message =
      outcome === 'unchanged'
        ? `Aucun changement visible autour de ${designation(element)} à la prise de focus : captures identiques avec et sans focus${total}.`
        : `${designation(element)} reçoit le focus sans être visible : taille nulle ou hors de la fenêtre${total}.`;
    return {
      criterion: '10.7',
      test: '10.7.1',
      detector: FOCUS_VISIBLE_DETECTOR_ID,
      ruleId: outcome === 'unchanged' ? 'focus-not-visible' : 'focus-on-hidden-element',
      level: 'review',
      message,
      evidence,
    };
  });
}

function warnings(probe: FocusVisibilityProbe): string[] {
  const list: string[] = [];
  if (probe.end === 'limit') {
    list.push(
      `Seuls les ${probe.checks.length} premiers éléments atteints au clavier ont été examinés.`,
    );
  }
  if (probe.framesSkipped > 0) {
    list.push(`Contenu de ${probe.framesSkipped} cadre(s) non examiné (focus visible).`);
  }
  if (probe.end === 'frame') {
    list.push("Le focus n'est pas ressorti d'un cadre : parcours interrompu.");
  }
  return list;
}

/** Relevé → constats 10.7 (toujours `review`). Pure. */
export function analyzeFocusVisibility(
  probe: FocusVisibilityProbe,
  options: FocusVisibilityAnalysisOptions = {},
): DetectorResult {
  return {
    findings: [
      ...ruleFindings(probe, 'unchanged', options),
      ...ruleFindings(probe, 'hidden', options),
    ],
    notApplicable: [],
    warnings: warnings(probe),
  };
}
