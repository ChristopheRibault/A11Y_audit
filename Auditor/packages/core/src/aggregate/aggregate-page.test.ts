import { describe, expect, it } from 'vitest';
import { createAxeDetector } from '../detectors/static/axe/axe-detector.ts';
import { axeResultsToDetectorResult, type AxeRawResults } from '../detectors/static/axe/convert.ts';
import imagesJson from '../detectors/static/axe/__fixtures__/images.json' with { type: 'json' };
import { AXE_INCOMPLETE_AS_WARNING, AXE_RULE_CRITERIA } from '../detectors/static/axe/mapping.ts';
import type { CriterionId, DetectorResult, DetectorRun, Finding, Level } from '../model/index.ts';
import { loadRgaaReferential } from '../referential/index.ts';
import { aggregatePage, type CriterionVerdict, type PageAggregation } from './aggregate-page.ts';

const referential = loadRgaaReferential('4.1.2');

// Détecteurs factices : seules comptent la couverture déclarée, l'issue et la sortie.

function finding(criterion: CriterionId, level: Level, ruleId = `regle-${level}`): Finding {
  return {
    criterion,
    detector: 'factice',
    ruleId,
    level,
    message: `Constat ${level} sur ${criterion}`,
    evidence: [{ kind: 'element', selector: `#${ruleId}` }],
  };
}

function succeeded(
  detector: string,
  criteria: CriterionId[],
  result: Partial<DetectorResult> = {},
): DetectorRun {
  return {
    detector,
    detectorVersion: '1.0.0',
    criteria,
    startedAt: '2026-12-07T10:00:00.000Z',
    durationMs: 10,
    outcome: 'succeeded',
    result: { findings: [], notApplicable: [], warnings: [], ...result },
  };
}

function failed(detector: string, criteria: CriterionId[]): DetectorRun {
  return {
    detector,
    detectorVersion: '1.0.0',
    criteria,
    startedAt: '2026-12-07T10:00:00.000Z',
    durationMs: 10,
    outcome: 'failed',
    error: { message: 'Le détecteur a planté.' },
  };
}

function aggregate(...runs: DetectorRun[]): PageAggregation {
  return aggregatePage(runs, referential);
}

function verdict(aggregation: PageAggregation, criterion: CriterionId): CriterionVerdict {
  const found = aggregation.verdicts.find((v) => v.criterion === criterion);
  if (found === undefined) throw new Error(`Aucun verdict pour ${criterion}`);
  return found;
}

function statusOf(aggregation: PageAggregation, criterion: CriterionId) {
  return verdict(aggregation, criterion).proposedStatus;
}

describe('aggregatePage : ensemble des verdicts', () => {
  it('aucune exécution : 106 verdicts non_evalue, dans l’ordre du référentiel', () => {
    const aggregation = aggregate();
    expect(aggregation.verdicts.map((v) => v.criterion)).toEqual(
      referential.criteria.map((c) => c.id),
    );
    expect(aggregation.verdicts).toHaveLength(106);
    expect(aggregation.verdicts[0]?.criterion).toBe('1.1');
    expect(aggregation.verdicts.at(-1)?.criterion).toBe('13.12');
    expect(new Set(aggregation.verdicts.map((v) => v.proposedStatus))).toEqual(
      new Set(['non_evalue']),
    );
    expect(aggregation.unmapped).toEqual([]);
    expect(aggregation.warnings).toEqual([]);
  });

  it('un verdict sans rien : listes vides', () => {
    expect(verdict(aggregate(), '8.1')).toEqual({
      criterion: '8.1',
      proposedStatus: 'non_evalue',
      findings: [],
      coveredBy: [],
      failedDetectors: [],
      notApplicableBy: [],
    });
  });
});

describe('aggregatePage : couverture', () => {
  it('critère non couvert : non_evalue', () => {
    expect(statusOf(aggregate(succeeded('a', ['8.3'])), '8.5')).toBe('non_evalue');
  });

  it('couvert, réussi, sans constat : aucun_probleme_detecte, coveredBy renseigné', () => {
    const v = verdict(aggregate(succeeded('a', ['8.3']), succeeded('b', ['8.3'])), '8.3');
    expect(v.proposedStatus).toBe('aucun_probleme_detecte');
    expect(v.coveredBy).toEqual(['a', 'b']);
    expect(v.failedDetectors).toEqual([]);
  });
});

describe('aggregatePage : constats', () => {
  it('constat certain : non_conforme, constat rattaché', () => {
    const f = finding('8.3', 'certain');
    const v = verdict(aggregate(succeeded('a', ['8.3'], { findings: [f] })), '8.3');
    expect(v.proposedStatus).toBe('non_conforme');
    expect(v.findings).toEqual([f]);
  });

  it('constat review : a_verifier', () => {
    const run = succeeded('a', ['9.1'], { findings: [finding('9.1', 'review')] });
    expect(statusOf(aggregate(run), '9.1')).toBe('a_verifier');
  });

  it('constat ai : a_verifier', () => {
    const run = succeeded('a', ['1.3'], { findings: [finding('1.3', 'ai')] });
    expect(statusOf(aggregate(run), '1.3')).toBe('a_verifier');
  });

  it('certain et review sur le même critère : non_conforme', () => {
    const run = succeeded('a', ['1.1'], {
      findings: [finding('1.1', 'review'), finding('1.1', 'certain')],
    });
    expect(statusOf(aggregate(run), '1.1')).toBe('non_conforme');
  });

  it('constats répartis : chaque critère reçoit les siens', () => {
    const run = succeeded('a', ['1.1', '8.3'], {
      findings: [finding('1.1', 'certain'), finding('8.3', 'review')],
    });
    const aggregation = aggregate(run);
    expect(verdict(aggregation, '1.1').findings.map((f) => f.criterion)).toEqual(['1.1']);
    expect(verdict(aggregation, '8.3').findings.map((f) => f.criterion)).toEqual(['8.3']);
  });

  it('ordre des constats d’un critère : ordre des exécutions, puis des constats', () => {
    const a1 = finding('1.1', 'review', 'a1');
    const a2 = finding('1.1', 'certain', 'a2');
    const b1 = finding('1.1', 'review', 'b1');
    const aggregation = aggregate(
      succeeded('a', ['1.1'], { findings: [a1, a2] }),
      succeeded('b', ['1.1'], { findings: [b1] }),
    );
    expect(verdict(aggregation, '1.1').findings).toEqual([a1, a2, b1]);
  });

  // Étape 1.6 : sans avertissement (une cible indicative produit des constats hors couverture).
  it('constat hors de la couverture déclarée : compté, sans avertissement', () => {
    const run = succeeded('a', ['8.3'], { findings: [finding('8.5', 'certain')] });
    const aggregation = aggregate(run);
    expect(statusOf(aggregation, '8.5')).toBe('non_conforme');
    expect(verdict(aggregation, '8.5').coveredBy).toEqual([]);
    expect(aggregation.warnings).toEqual([]);
  });

  it('constat « à vérifier » hors couverture : a_verifier, critère toujours non couvert', () => {
    const run = succeeded('a', ['8.3'], { findings: [finding('1.3', 'review')] });
    const aggregation = aggregate(run);
    expect(statusOf(aggregation, '1.3')).toBe('a_verifier');
    expect(verdict(aggregation, '1.3').coveredBy).toEqual([]);
  });
});

describe('aggregatePage : échecs de détecteurs', () => {
  it('détecteur couvrant en échec : non_evalue, failedDetectors renseigné', () => {
    const v = verdict(aggregate(failed('a', ['8.3'])), '8.3');
    expect(v.proposedStatus).toBe('non_evalue');
    expect(v.failedDetectors).toEqual(['a']);
    expect(v.coveredBy).toEqual([]);
  });

  it('un réussi sans constat et un en échec : non_evalue', () => {
    const v = verdict(aggregate(succeeded('a', ['8.3']), failed('b', ['8.3'])), '8.3');
    expect(v.proposedStatus).toBe('non_evalue');
    expect(v.coveredBy).toEqual(['a']);
    expect(v.failedDetectors).toEqual(['b']);
  });

  it('constat certain d’un détecteur et échec d’un autre : non_conforme', () => {
    const aggregation = aggregate(
      succeeded('a', ['1.1'], { findings: [finding('1.1', 'certain')] }),
      failed('b', ['1.1']),
    );
    expect(statusOf(aggregation, '1.1')).toBe('non_conforme');
  });

  it('constat review d’un détecteur et échec d’un autre : a_verifier', () => {
    const aggregation = aggregate(
      failed('b', ['1.1']),
      succeeded('a', ['1.1'], { findings: [finding('1.1', 'review')] }),
    );
    expect(statusOf(aggregation, '1.1')).toBe('a_verifier');
  });

  it('l’échec d’un détecteur ne touche pas les critères qu’il ne couvre pas', () => {
    const aggregation = aggregate(succeeded('a', ['8.3']), failed('b', ['8.5']));
    expect(statusOf(aggregation, '8.3')).toBe('aucun_probleme_detecte');
    expect(statusOf(aggregation, '8.5')).toBe('non_evalue');
  });
});

describe('aggregatePage : non applicable', () => {
  it('proposé par un détecteur réussi : non_applicable, notApplicableBy renseigné', () => {
    const v = verdict(aggregate(succeeded('a', ['2.1'], { notApplicable: ['2.1'] })), '2.1');
    expect(v.proposedStatus).toBe('non_applicable');
    expect(v.notApplicableBy).toEqual(['a']);
  });

  it('contredit par un constat : statut du constat, avec un avertissement', () => {
    const aggregation = aggregate(
      succeeded('inventaire', ['2.1'], { notApplicable: ['2.1'] }),
      succeeded('a', ['2.1'], { findings: [finding('2.1', 'certain')] }),
    );
    expect(statusOf(aggregation, '2.1')).toBe('non_conforme');
    expect(aggregation.warnings).toHaveLength(1);
    expect(aggregation.warnings[0]).toContain('2.1');
  });

  it('avec un détecteur couvrant en échec : non_evalue', () => {
    const aggregation = aggregate(
      succeeded('inventaire', ['2.1'], { notApplicable: ['2.1'] }),
      failed('a', ['2.1']),
    );
    expect(statusOf(aggregation, '2.1')).toBe('non_evalue');
  });

  it('proposé par un détecteur qui ne couvre pas le critère : non_applicable', () => {
    const v = verdict(aggregate(succeeded('inventaire', [], { notApplicable: ['4.3'] })), '4.3');
    expect(v.proposedStatus).toBe('non_applicable');
    expect(v.coveredBy).toEqual([]);
    expect(v.notApplicableBy).toEqual(['inventaire']);
  });
});

describe('aggregatePage : constats non rattachés', () => {
  it('critère « ? » : dans unmapped, aucun verdict modifié', () => {
    const unmapped = finding('?', 'certain', 'target-size');
    const aggregation = aggregate(succeeded('a', [], { findings: [unmapped] }));
    expect(aggregation.unmapped).toEqual([unmapped]);
    expect(aggregation.verdicts.every((v) => v.proposedStatus === 'non_evalue')).toBe(true);
    expect(aggregation.verdicts.every((v) => v.findings.length === 0)).toBe(true);
    expect(aggregation.warnings).toEqual([]);
  });

  it('critère absent du référentiel : dans unmapped, avec un avertissement', () => {
    const unknown = finding('14.1', 'certain');
    const aggregation = aggregate(succeeded('a', ['14.1'], { findings: [unknown] }));
    expect(aggregation.unmapped).toEqual([unknown]);
    expect(aggregation.verdicts).toHaveLength(106);
    expect(aggregation.warnings).toHaveLength(1);
    expect(aggregation.warnings[0]).toContain('14.1');
  });

  // Étape 1.6 : remplace le test de dédoublonnage de l'avertissement « hors couverture », retiré.
  it('plusieurs constats sur un même critère absent du référentiel : un seul avertissement', () => {
    const run = succeeded('a', ['14.1'], {
      findings: [finding('14.1', 'certain', 'r1'), finding('14.1', 'review', 'r2')],
    });
    const aggregation = aggregate(run);
    expect(aggregation.unmapped).toHaveLength(2);
    expect(aggregation.warnings).toHaveLength(1);
  });
});

describe('aggregatePage : propriétés', () => {
  it('même entrée, même sortie', () => {
    const runs = [
      succeeded('a', ['1.1', '8.3'], {
        findings: [finding('1.1', 'certain'), finding('?', 'review')],
      }),
      failed('b', ['8.5']),
    ];
    expect(aggregatePage(runs, referential)).toEqual(aggregatePage(runs, referential));
  });

  it('ne modifie pas les exécutions reçues', () => {
    const runs = [succeeded('a', ['1.1'], { findings: [finding('1.1', 'certain')] })];
    const copy = structuredClone(runs);
    aggregatePage(runs, referential);
    expect(runs).toEqual(copy);
  });
});

describe('aggregatePage : cas réaliste (détecteur axe, page « images »)', () => {
  it('1.1 non_conforme, les 31 autres critères couverts sans problème détecté, le reste non évalué', () => {
    const detector = createAxeDetector();
    const result = axeResultsToDetectorResult(imagesJson as AxeRawResults, {
      mapping: AXE_RULE_CRITERIA,
      maxNodesPerRule: 10,
      expectedVersion: detector.version,
      incompleteAsWarning: AXE_INCOMPLETE_AS_WARNING,
    });
    const run: DetectorRun = {
      detector: detector.id,
      detectorVersion: detector.version,
      criteria: detector.criteria,
      startedAt: '2026-12-07T10:00:00.000Z',
      durationMs: 800,
      outcome: 'succeeded',
      result,
    };
    const aggregation = aggregate(run);

    const byStatus = (status: string) =>
      aggregation.verdicts.filter((v) => v.proposedStatus === status).map((v) => v.criterion);
    expect(byStatus('non_conforme')).toEqual(['1.1']);
    expect(verdict(aggregation, '1.1').findings).toHaveLength(6);
    expect(byStatus('aucun_probleme_detecte')).toEqual(
      detector.criteria.filter((c) => c !== '1.1'),
    );
    expect(byStatus('aucun_probleme_detecte')).toHaveLength(31);
    expect(byStatus('non_evalue')).toHaveLength(74);
    expect(aggregation.unmapped).toEqual([]);
    expect(aggregation.warnings).toEqual([]);
  });
});
