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

type Flagged = Exclude<FocusCheck['outcome'], 'visible'>;

/** Ordre des constats (spec 2.8 §5) ; le détecteur numérote les captures dans cet ordre. */
export const FOCUS_FINDING_ORDER: readonly Flagged[] = ['unchanged', 'covered', 'hidden'];

const RULE_IDS: Record<Flagged, string> = {
  unchanged: 'focus-not-visible',
  covered: 'focus-covered',
  hidden: 'focus-on-hidden-element',
};

/** Message d'un constat, `total` en suffixe. */
function messageOf(check: FocusCheck, outcome: Flagged, total: string): string {
  const element = designation(check.element);
  switch (outcome) {
    case 'unchanged':
      return `Aucun changement visible autour de ${element} à la prise de focus : captures identiques avec et sans focus${total}.`;
    case 'covered': {
      const cover = check.coveredBy === undefined ? 'un élément' : designation(check.coveredBy);
      return `${element} reçoit le focus sous un élément fixé (${cover}) : la prise de focus n'est pas visible${total}.`;
    }
    case 'hidden':
      return `${element} reçoit le focus sans être visible : taille nulle ou hors de la fenêtre${total}.`;
  }
}

/** Constats d'une règle : 10 au plus, chaque message citant le total au-delà. */
function ruleFindings(
  probe: FocusVisibilityProbe,
  outcome: Flagged,
  options: FocusVisibilityAnalysisOptions,
): Finding[] {
  const concerned = probe.checks.flatMap((check, index) =>
    check.outcome === outcome ? [{ check, index }] : [],
  );
  const total =
    concerned.length > MAX_FOCUS_FINDINGS
      ? ` (${concerned.length} éléments concernés, ${MAX_FOCUS_FINDINGS} relevés)`
      : '';
  return concerned.slice(0, MAX_FOCUS_FINDINGS).map(({ check, index }) => {
    const evidence: Evidence[] = [check.element, check.coveredBy].flatMap((t) =>
      t === undefined ? [] : [{ kind: 'element' as const, selector: t.selector, html: t.html }],
    );
    const ref = options.screenshotRefs?.get(index);
    if (ref !== undefined) evidence.push({ kind: 'screenshot', ref });
    return {
      criterion: '10.7',
      test: '10.7.1',
      detector: FOCUS_VISIBLE_DETECTOR_ID,
      ruleId: RULE_IDS[outcome],
      level: 'review',
      message: messageOf(check, outcome, total),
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
    findings: FOCUS_FINDING_ORDER.flatMap((outcome) => ruleFindings(probe, outcome, options)),
    notApplicable: [],
    warnings: warnings(probe),
  };
}
