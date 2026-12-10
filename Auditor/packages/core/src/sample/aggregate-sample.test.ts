import { describe, expect, it } from 'vitest';
import type { PageAggregation } from '../aggregate/index.ts';
import type { Finding, ProposedStatus } from '../model/index.ts';
import { loadRgaaReferential } from '../referential/index.ts';
import { aggregateSample, type SamplePageAggregation } from './aggregate-sample.ts';

const referential = loadRgaaReferential('4.1.2');

function finding(criterion: string): Finding {
  return {
    criterion,
    detector: 'axe',
    ruleId: 'regle',
    level: 'certain',
    message: 'Constat',
    evidence: [{ kind: 'element', selector: '#x' }],
  };
}

/** Agrégation d'une page : statut par défaut pour tous les critères, sauf ceux indiqués (statut, constats). */
function page(
  id: string,
  overrides: Record<string, [ProposedStatus, number?]> = {},
  base: ProposedStatus = 'aucun_probleme_detecte',
): SamplePageAggregation {
  const aggregation: PageAggregation = {
    verdicts: referential.criteria.map((criterion) => {
      const [proposedStatus, count = 0] = overrides[criterion.id] ?? [base, 0];
      return {
        criterion: criterion.id,
        proposedStatus,
        findings: Array.from({ length: count }, () => finding(criterion.id)),
        coveredBy: [],
        failedDetectors: [],
        notApplicableBy: [],
      };
    }),
    unmapped: [],
    warnings: [],
  };
  return { id, aggregation };
}

const failed = (id: string): SamplePageAggregation => ({ id, aggregation: null });

function verdictOf(pages: SamplePageAggregation[], criterion: string) {
  const verdict = aggregateSample(pages, referential).verdicts.find(
    (v) => v.criterion === criterion,
  );
  if (verdict === undefined) throw new Error(`Verdict absent : ${criterion}`);
  return verdict;
}

const EMPTY_PAGES: Record<ProposedStatus, string[]> = {
  non_conforme: [],
  a_verifier: [],
  aucun_probleme_detecte: [],
  non_applicable: [],
  non_evalue: [],
};

describe('aggregateSample : statut de l’échantillon (§6)', () => {
  it.each<[string, ProposedStatus[], ProposedStatus]>([
    [
      'une page non conforme suffit',
      ['aucun_probleme_detecte', 'non_conforme', 'a_verifier'],
      'non_conforme',
    ],
    [
      'sinon une page à vérifier',
      ['aucun_probleme_detecte', 'a_verifier', 'non_evalue'],
      'a_verifier',
    ],
    [
      'sinon une page non évaluée',
      ['aucun_probleme_detecte', 'non_evalue', 'non_applicable'],
      'non_evalue',
    ],
    [
      'sinon aucun problème (applicable sur une page suffit)',
      ['non_applicable', 'aucun_probleme_detecte'],
      'aucun_probleme_detecte',
    ],
    ['non applicable sur toutes les pages', ['non_applicable', 'non_applicable'], 'non_applicable'],
    ['une seule page', ['a_verifier'], 'a_verifier'],
  ])('%s', (_, statuses, expected) => {
    const pages = statuses.map((status, i) => page(`page-${i + 1}`, { '1.1': [status] }));
    expect(verdictOf(pages, '1.1').proposedStatus).toBe(expected);
  });

  it('page non auditable : non évaluée pour tous les critères', () => {
    const pages = [page('page-1', {}, 'non_applicable'), failed('page-2')];
    const result = aggregateSample(pages, referential);
    expect(new Set(result.verdicts.map((v) => v.proposedStatus))).toEqual(new Set(['non_evalue']));
  });

  it('page non auditable : un « non conforme » ailleurs l’emporte', () => {
    const pages = [page('page-1', { '1.1': ['non_conforme', 2] }), failed('page-2')];
    expect(verdictOf(pages, '1.1').proposedStatus).toBe('non_conforme');
  });

  it('aucune page : tout non évalué', () => {
    const result = aggregateSample([], referential);
    expect(result.verdicts.every((v) => v.proposedStatus === 'non_evalue')).toBe(true);
    expect(result).toMatchObject({ auditedPages: 0, failedPages: 0 });
  });
});

describe('aggregateSample : détail par critère', () => {
  it('pages rangées par statut, dans l’ordre de l’échantillon ; non auditables en non évalué', () => {
    const pages = [
      page('page-1', { '1.1': ['non_conforme', 3] }),
      page('page-2', { '1.1': ['non_applicable'] }),
      failed('page-3'),
      page('page-4', { '1.1': ['non_conforme', 1] }),
      page('page-5', { '1.1': ['a_verifier', 2] }),
    ];
    expect(verdictOf(pages, '1.1')).toEqual({
      criterion: '1.1',
      proposedStatus: 'non_conforme',
      pages: {
        ...EMPTY_PAGES,
        non_conforme: ['page-1', 'page-4'],
        a_verifier: ['page-5'],
        non_applicable: ['page-2'],
        non_evalue: ['page-3'],
      },
      findingCount: 6,
    });
  });

  it('106 verdicts, ordre du référentiel', () => {
    const result = aggregateSample([page('page-1')], referential);
    expect(result.verdicts.map((v) => v.criterion)).toEqual(referential.criteria.map((c) => c.id));
  });

  it('décomptes : par statut de l’échantillon (somme 106), pages auditées et non auditables', () => {
    const pages = [
      page('page-1', {
        '1.1': ['non_conforme', 1],
        '8.6': ['a_verifier', 1],
        '2.1': ['non_applicable'],
      }),
      page('page-2', { '2.1': ['non_applicable'], '3.1': ['non_evalue'] }),
      failed('page-3'),
    ];
    const result = aggregateSample(pages, referential);
    // La page non auditable rend non évalués tous les critères sans constat ailleurs.
    expect(result.summary).toEqual({
      non_conforme: 1,
      a_verifier: 1,
      aucun_probleme_detecte: 0,
      non_applicable: 0,
      non_evalue: 104,
    });
    expect(result).toMatchObject({ auditedPages: 2, failedPages: 1 });
  });

  it('sans page en échec : aucun problème et non applicable possibles', () => {
    const pages = [
      page('page-1', { '2.1': ['non_applicable'] }),
      page('page-2', { '2.1': ['non_applicable'] }),
    ];
    const { summary } = aggregateSample(pages, referential);
    expect(summary).toEqual({
      non_conforme: 0,
      a_verifier: 0,
      aucun_probleme_detecte: 105,
      non_applicable: 1,
      non_evalue: 0,
    });
  });
});
