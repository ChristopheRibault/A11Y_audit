import type { DetectorResult, Evidence, Finding } from '../../../model/index.ts';
import { REFLOW_DETECTOR_ID } from './ids.ts';
import type { ReflowException, ReflowOffender, ReflowProbe } from './probe.ts';

export interface ReflowAnalysisOptions {
  /** Référence de la capture pleine page à 320 px, citée en preuve. */
  screenshotRef?: string;
}

const PREFIX = 'À 320 px de large,';

const IMAGE = "admis s'il s'agit d'une image ou d'un graphique (cas particulier du critère)";
const EMBEDDED =
  'admis si le contenu intégré exige deux dimensions (jeu, carte, interface à ascenseur horizontal…, cas particulier du critère)';
const CODE =
  "admis si les retours à la ligne du code ont du sens (le code n'est pas dans la liste des cas particuliers du RGAA : à juger)";

/** Raison d'admettre le défilement, par famille de cas particulier (spec 2.4 §9 point 5). */
const EXCEPTION_REASONS: Record<ReflowException, string> = {
  table: "admis s'il s'agit d'un tableau de données (cas particulier du critère)",
  img: IMAGE,
  picture: IMAGE,
  svg: IMAGE,
  canvas: IMAGE,
  map: IMAGE,
  video: "admis s'il s'agit d'une vidéo (cas particulier du critère)",
  iframe: EMBEDDED,
  object: EMBEDDED,
  embed: EMBEDDED,
  pre: CODE,
  code: CODE,
};

const CLIPPED =
  "contenu coupé, inaccessible (overflow-x: hidden), sauf s'il est masqué à dessein (menu fermé…)";

const VERTICAL_WARNING =
  "Page en écriture verticale : le défilement à 256 px de haut (test 10.11.2) n'est pas vérifié.";

function finding(
  fields: Pick<Finding, 'ruleId' | 'level' | 'message'>,
  evidence: Evidence[],
): Finding {
  return {
    criterion: '10.11',
    test: '10.11.1',
    detector: REFLOW_DETECTOR_ID,
    ...fields,
    evidence,
  };
}

/** « <div> « Nom » », et l'ancêtre d'exception s'il n'est pas l'élément lui-même. */
function designation({ element, exception }: ReflowOffender): string {
  const own = `<${element.tag}> « ${element.name || element.selector} »`;
  return exception === null || exception === element.tag ? own : `${own} (dans <${exception}>)`;
}

/** « dépasse le bord droit de N px », ou « a un contenu qui dépasse… ». */
function exceeds({ cause, overflowBy }: ReflowOffender): string {
  const verb = cause === 'box' ? 'dépasse' : 'a un contenu qui dépasse';
  return `${verb} le bord droit de ${overflowBy} px`;
}

function offenderFinding(probe: ReflowProbe, offender: ReflowOffender, measures: Evidence[]) {
  const total =
    probe.offendersTotal > probe.offenders.length
      ? ` (${probe.offendersTotal} éléments concernés, ${probe.offenders.length} relevés)`
      : '';
  const evidence: Evidence[] = [
    { kind: 'element', selector: offender.element.selector, html: offender.element.html },
    ...measures,
  ];
  const who = designation(offender);
  if (probe.viewportOverflow === 'clip') {
    const message = `${PREFIX} ${who} ${exceeds(offender)} : ${CLIPPED}${total}.`;
    return finding({ ruleId: 'reflow-clipped', level: 'review', message }, evidence);
  }
  if (offender.exception !== null) {
    const reason = EXCEPTION_REASONS[offender.exception];
    const message = `${PREFIX} ${who} fait défiler la page horizontalement (${offender.overflowBy} px) : ${reason}${total}.`;
    return finding({ ruleId: 'reflow-exception', level: 'review', message }, evidence);
  }
  const message = `${PREFIX} la page défile horizontalement : ${who} ${exceeds(offender)}${total}.`;
  return finding({ ruleId: 'reflow-horizontal-scroll', level: 'certain', message }, evidence);
}

/** Débordement sans élément désigné (élément invisible…) : la mesure seule. */
function pageFinding(probe: ReflowProbe, measures: Evidence[]): Finding {
  const width = `largeur du contenu : ${probe.scrollWidth} px`;
  if (probe.viewportOverflow === 'clip') {
    const message = `${PREFIX} le contenu dépasse le bord droit (${width}) : ${CLIPPED}.`;
    return finding({ ruleId: 'reflow-clipped', level: 'review', message }, measures);
  }
  const message = `${PREFIX} la page défile horizontalement (${width}).`;
  return finding({ ruleId: 'reflow-horizontal-scroll', level: 'certain', message }, measures);
}

/** Relevé → constats 10.11 (test 10.11.1). Pure. */
export function analyzeReflow(
  probe: ReflowProbe,
  options: ReflowAnalysisOptions = {},
): DetectorResult {
  if (probe.writingMode === 'vertical') {
    return { findings: [], notApplicable: [], warnings: [VERTICAL_WARNING] };
  }
  if (!probe.overflows) return { findings: [], notApplicable: [], warnings: [] };

  const measures: Evidence[] = [
    {
      kind: 'measure',
      name: 'scrollWidth',
      value: probe.scrollWidth,
      unit: 'px',
      expected: `≤ ${probe.viewport.width}`,
    },
  ];
  if (options.screenshotRef !== undefined) {
    measures.push({ kind: 'screenshot', ref: options.screenshotRef });
  }
  const findings =
    probe.offenders.length === 0
      ? [pageFinding(probe, measures)]
      : probe.offenders.map((offender) => offenderFinding(probe, offender, measures));
  return { findings, notApplicable: [], warnings: [] };
}
