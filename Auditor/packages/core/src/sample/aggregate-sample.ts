import type { PageAggregation } from '../aggregate/index.ts';
import type { CriterionId, ProposedStatus } from '../model/index.ts';
import type { RgaaReferential } from '../referential/index.ts';

/** Page de l'échantillon vue par l'agrégation : `aggregation` vaut `null` pour une page non auditable. */
export interface SamplePageAggregation {
  id: string;
  aggregation: PageAggregation | null;
}

export interface SampleVerdict {
  criterion: CriterionId;
  proposedStatus: ProposedStatus;
  /** Identifiants des pages, par statut proposé sur la page (pages non auditables dans `non_evalue`). */
  pages: Record<ProposedStatus, string[]>;
  /** Constats rattachés au critère, toutes pages confondues. */
  findingCount: number;
}

export interface SampleAggregation {
  /** Un verdict par critère du référentiel, dans l'ordre du référentiel. */
  verdicts: SampleVerdict[];
  summary: Record<ProposedStatus, number>;
  auditedPages: number;
  failedPages: number;
}

/** Ordre de priorité du statut de l'échantillon : le premier statut présent sur une page l'emporte. */
const SAMPLE_PRIORITY: readonly ProposedStatus[] = [
  'non_conforme',
  'a_verifier',
  'non_evalue',
  'aucun_probleme_detecte',
  'non_applicable',
];

function emptyByStatus<T>(make: () => T): Record<ProposedStatus, T> {
  return {
    non_conforme: make(),
    a_verifier: make(),
    aucun_probleme_detecte: make(),
    non_applicable: make(),
    non_evalue: make(),
  };
}

/** Verdicts des pages → verdict de l'échantillon par critère (spec 4.1, §6). Pure. */
export function aggregateSample(
  pages: readonly SamplePageAggregation[],
  referential: RgaaReferential,
): SampleAggregation {
  const summary = emptyByStatus(() => 0);
  const indexed = pages.map((page) => ({
    id: page.id,
    verdicts: new Map(page.aggregation?.verdicts.map((v) => [v.criterion, v])),
  }));
  const verdicts = referential.criteria.map(({ id }): SampleVerdict => {
    const byStatus = emptyByStatus<string[]>(() => []);
    let findingCount = 0;
    for (const page of indexed) {
      const verdict = page.verdicts.get(id);
      if (verdict === undefined) {
        byStatus.non_evalue.push(page.id);
      } else {
        byStatus[verdict.proposedStatus].push(page.id);
        findingCount += verdict.findings.length;
      }
    }
    const proposedStatus =
      SAMPLE_PRIORITY.find((status) => byStatus[status].length > 0) ?? 'non_evalue';
    summary[proposedStatus] += 1;
    return { criterion: id, proposedStatus, pages: byStatus, findingCount };
  });
  const failedPages = pages.filter((page) => page.aggregation === null).length;
  return { verdicts, summary, auditedPages: pages.length - failedPages, failedPages };
}
