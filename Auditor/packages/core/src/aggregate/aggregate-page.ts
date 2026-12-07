import type { CriterionId, DetectorRun, Finding, ProposedStatus } from '../model/index.ts';
import type { RgaaReferential } from '../referential/index.ts';

export interface CriterionVerdict {
  criterion: CriterionId;
  proposedStatus: ProposedStatus;
  /** Constats rattachés à ce critère : ordre des exécutions, puis ordre des constats. */
  findings: Finding[];
  /** Détecteurs (id) qui couvrent ce critère et se sont exécutés sans erreur. */
  coveredBy: string[];
  /** Détecteurs (id) qui couvrent ce critère et ont échoué. */
  failedDetectors: string[];
  /** Détecteurs (id) qui proposent « non applicable » pour ce critère. */
  notApplicableBy: string[];
}

export interface PageAggregation {
  /** Un verdict par critère du référentiel, dans l'ordre du référentiel. */
  verdicts: CriterionVerdict[];
  /** Constats sans critère exploitable (`?`, ou critère absent du référentiel), dans l'ordre d'arrivée. */
  unmapped: Finding[];
  warnings: string[];
}

/**
 * Cascade de la spec 1.4 (§3) : la première condition remplie l'emporte.
 * Un constat compte même si un autre détecteur a échoué ; sans constat, un échec rend le critère non évalué.
 */
function proposeStatus(verdict: CriterionVerdict): ProposedStatus {
  if (verdict.findings.some((finding) => finding.level === 'certain')) return 'non_conforme';
  if (verdict.findings.length > 0) return 'a_verifier';
  if (verdict.failedDetectors.length > 0) return 'non_evalue';
  if (verdict.notApplicableBy.length > 0) return 'non_applicable';
  if (verdict.coveredBy.length > 0) return 'aucun_probleme_detecte';
  return 'non_evalue';
}

function emptyVerdict(criterion: CriterionId): CriterionVerdict {
  return {
    criterion,
    proposedStatus: 'non_evalue',
    findings: [],
    coveredBy: [],
    failedDetectors: [],
    notApplicableBy: [],
  };
}

type SucceededRun = Extract<DetectorRun, { outcome: 'succeeded' }>;

/** État de l'agrégation d'une page, rempli exécution par exécution. */
interface Accumulator {
  readonly referentialVersion: string;
  /** Un verdict par critère du référentiel ; l'ordre d'insertion est celui du référentiel. */
  readonly verdicts: Map<CriterionId, CriterionVerdict>;
  readonly unmapped: Finding[];
  /** Un `Set` garde l'ordre d'insertion et n'émet pas deux fois le même avertissement. */
  readonly warnings: Set<string>;
}

/** Étape 1 : la couverture déclarée du détecteur, rangée selon l'issue de son exécution. */
function recordCoverage(acc: Accumulator, run: DetectorRun): void {
  for (const criterion of run.criteria) {
    const verdict = acc.verdicts.get(criterion);
    if (verdict === undefined) continue;
    const list = run.outcome === 'succeeded' ? verdict.coveredBy : verdict.failedDetectors;
    list.push(run.detector);
  }
}

/** Étape 2 : un constat va sous son critère, ou dans `unmapped` s'il n'a pas de critère exploitable. */
function recordFinding(acc: Accumulator, run: SucceededRun, finding: Finding): void {
  const verdict = acc.verdicts.get(finding.criterion);
  if (verdict === undefined) {
    acc.unmapped.push(finding);
    if (finding.criterion !== '?') {
      acc.warnings.add(
        `Constat du détecteur « ${run.detector} » sur le critère ${finding.criterion}, absent du référentiel RGAA ${acc.referentialVersion} : classé non rattaché.`,
      );
    }
    return;
  }
  if (!run.criteria.includes(finding.criterion)) {
    acc.warnings.add(
      `Constat du détecteur « ${run.detector} » sur le critère ${finding.criterion}, hors de sa couverture déclarée.`,
    );
  }
  verdict.findings.push(finding);
}

/** Étape 3 : les propositions « non applicable » (critères inconnus ignorés). */
function recordNotApplicable(acc: Accumulator, run: SucceededRun): void {
  for (const criterion of run.result.notApplicable) {
    acc.verdicts.get(criterion)?.notApplicableBy.push(run.detector);
  }
}

/** Étape 4 : le statut proposé, et l'avertissement si « non applicable » est contredit par des constats. */
function conclude(acc: Accumulator, verdict: CriterionVerdict): void {
  verdict.proposedStatus = proposeStatus(verdict);
  if (verdict.notApplicableBy.length > 0 && verdict.findings.length > 0) {
    acc.warnings.add(
      `Critère ${verdict.criterion} : « non applicable » proposé par ${verdict.notApplicableBy.join(', ')}, mais des constats existent ; les constats l'emportent.`,
    );
  }
}

/**
 * Exécutions des détecteurs sur une page → un verdict proposé par critère du référentiel.
 * Pure : ne modifie pas les exécutions reçues ; même entrée, même sortie.
 */
export function aggregatePage(
  runs: readonly DetectorRun[],
  referential: RgaaReferential,
): PageAggregation {
  const acc: Accumulator = {
    referentialVersion: referential.version,
    verdicts: new Map(referential.criteria.map((c) => [c.id, emptyVerdict(c.id)])),
    unmapped: [],
    warnings: new Set(),
  };

  for (const run of runs) {
    recordCoverage(acc, run);
    // Un détecteur en échec n'a ni constats ni propositions : seule sa couverture compte.
    if (run.outcome !== 'succeeded') continue;
    for (const finding of run.result.findings) recordFinding(acc, run, finding);
    recordNotApplicable(acc, run);
  }
  for (const verdict of acc.verdicts.values()) conclude(acc, verdict);

  return {
    verdicts: [...acc.verdicts.values()],
    unmapped: acc.unmapped,
    warnings: [...acc.warnings],
  };
}
