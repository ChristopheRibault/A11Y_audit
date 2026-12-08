import type { Page } from 'playwright';
import { describe, expect, expectTypeOf, it } from 'vitest';
import type { ArtifactStore } from '../artifacts/index.ts';
import type { PageSnapshot } from '../collect/index.ts';
import invalidRuns from './__fixtures__/detector-runs.invalid.json' with { type: 'json' };
import validRuns from './__fixtures__/detector-runs.valid.json' with { type: 'json' };
import {
  detectorKindSchema,
  detectorResultSchema,
  detectorRunSchema,
  type CriterionId,
  type Detector,
  type DetectorContext,
  type DetectorResult,
  type DetectorRun,
} from './index.ts';
import { expectRejectedAt, type InvalidCase } from '../test-support/zod.ts';

describe('detectorRunSchema : fixtures', () => {
  it.each(validRuns)('accepte : $case', ({ value }) => {
    expect(detectorRunSchema.parse(value)).toEqual(value);
  });

  it.each(invalidRuns as InvalidCase[])('refuse : $case', (invalidCase) => {
    expectRejectedAt(detectorRunSchema, invalidCase);
  });
});

describe('detectorKindSchema', () => {
  it('accepte exactement static, dynamic et ai', () => {
    expect(detectorKindSchema.options).toEqual(['static', 'dynamic', 'ai']);
  });
});

describe('detectorResultSchema', () => {
  it('accepte un résultat vide', () => {
    const empty = { findings: [], notApplicable: [], warnings: [] };
    expect(detectorResultSchema.parse(empty)).toEqual(empty);
  });

  it('refuse un avertissement qui n’est pas du texte', () => {
    expectRejectedAt(detectorResultSchema, {
      case: 'avertissement numérique',
      path: ['warnings', 0],
      value: { findings: [], notApplicable: [], warnings: [42] },
    });
  });
});

describe('Detector : un détecteur factice respecte le contrat', () => {
  const fakeDetector: Detector = {
    id: 'fake',
    version: '0.0.0',
    kind: 'static',
    criteria: ['8.1', '8.3'],
    run(ctx: DetectorContext): Promise<DetectorResult> {
      return Promise.resolve({
        findings: [
          {
            criterion: '8.1',
            detector: 'fake',
            ruleId: 'doctype',
            level: 'certain',
            message: `Pas de doctype sur ${ctx.url}.`,
            evidence: [{ kind: 'excerpt', label: 'doctype', value: 'absent' }],
          },
        ],
        notApplicable: ['8.3'],
        warnings: [],
      });
    },
  };

  it('produit un résultat conforme au schéma', async () => {
    // Détecteur factice : il n'utilise ni la page vivante, ni l'instantané, ni l'entrepôt : des objets
    // vides suffisent.
    const result = await fakeDetector.run({
      url: 'http://localhost/fixture.html',
      page: {} as Page,
      snapshot: {} as PageSnapshot,
      artifacts: {} as ArtifactStore,
    });
    expect(detectorResultSchema.parse(result)).toEqual(result);
  });

  it('a des critères typés CriterionId', () => {
    expectTypeOf(fakeDetector.criteria).toEqualTypeOf<CriterionId[]>();
  });
});

describe('types déduits', () => {
  it('DetectorRun réussi expose result, échoué expose error', () => {
    type Succeeded = Extract<DetectorRun, { outcome: 'succeeded' }>;
    type Failed = Extract<DetectorRun, { outcome: 'failed' }>;
    expectTypeOf<Succeeded['result']>().toEqualTypeOf<DetectorResult>();
    expectTypeOf<Succeeded>().not.toHaveProperty('error');
    expectTypeOf<Failed['error']>().toEqualTypeOf<{ message: string }>();
    expectTypeOf<Failed>().not.toHaveProperty('result');
  });

  it('Detector.run renvoie une promesse de DetectorResult', () => {
    expectTypeOf<Detector['run']>().returns.toEqualTypeOf<Promise<DetectorResult>>();
    expectTypeOf<Detector['run']>().parameter(0).toEqualTypeOf<DetectorContext>();
  });

  // Étape 1.7 : l'instantané du collecteur s'ajoute au contexte. Étape 2.1 : l'entrepôt de fichiers.
  it('DetectorContext fournit l’URL finale, la page vivante, l’instantané et l’entrepôt', () => {
    expectTypeOf<DetectorContext>().toEqualTypeOf<{
      url: string;
      page: Page;
      snapshot: PageSnapshot;
      artifacts: ArtifactStore;
    }>();
  });
});
