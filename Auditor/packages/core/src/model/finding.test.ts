import { describe, expect, expectTypeOf, it } from 'vitest';
import invalidFindings from './__fixtures__/findings.invalid.json' with { type: 'json' };
import validFindings from './__fixtures__/findings.valid.json' with { type: 'json' };
import {
  criterionIdSchema,
  evidenceSchema,
  findingSchema,
  levelSchema,
  testIdSchema,
  type Evidence,
  type Finding,
  type Level,
} from './index.ts';
import { expectRejectedAt, type InvalidCase } from '../test-support/zod.ts';

/** Un constat valide, à décliner dans les tests construits en code. */
const baseFinding = {
  criterion: '1.1',
  detector: 'axe',
  ruleId: 'image-alt',
  level: 'certain',
  message: 'Image sans alternative textuelle.',
  evidence: [{ kind: 'element', selector: 'img' }],
};

describe('findingSchema : fixtures', () => {
  it.each(validFindings)('accepte : $case', ({ value }) => {
    expect(findingSchema.parse(value)).toEqual(value);
  });

  it.each(invalidFindings as InvalidCase[])('refuse : $case', (invalidCase) => {
    expectRejectedAt(findingSchema, invalidCase);
  });
});

describe('levelSchema', () => {
  it('accepte exactement certain, ai et review', () => {
    expect(levelSchema.options).toEqual(['certain', 'ai', 'review']);
  });
});

describe('criterionIdSchema', () => {
  it.each(['1.1', '1.10', '10.11', '13.12', '?'])('accepte %s', (id) => {
    expect(criterionIdSchema.safeParse(id).success).toBe(true);
  });

  it.each(['', '1', '1.', '.1', '1.1.1', 'A.1', '1.a', '100.1', '1.100', ' 1.1', '??'])(
    'refuse %j',
    (id) => {
      expect(criterionIdSchema.safeParse(id).success).toBe(false);
    },
  );
});

describe('testIdSchema', () => {
  it.each(['1.1.1', '10.11.2', '13.12.10'])('accepte %s', (id) => {
    expect(testIdSchema.safeParse(id).success).toBe(true);
  });

  it.each(['', '1.1', '1.1.', '1.1.1.1', '?', 'A.1.1'])('refuse %j', (id) => {
    expect(testIdSchema.safeParse(id).success).toBe(false);
  });
});

describe('evidenceSchema : longueur des extraits', () => {
  const at = (length: number) => 'x'.repeat(length);

  it('accepte un extrait de 1 000 caractères', () => {
    expect(evidenceSchema.safeParse({ kind: 'excerpt', value: at(1000) }).success).toBe(true);
    expect(
      evidenceSchema.safeParse({ kind: 'element', selector: 'img', html: at(1000) }).success,
    ).toBe(true);
  });

  it("refuse un extrait d'un caractère de plus", () => {
    expectRejectedAt(evidenceSchema, {
      case: 'excerpt trop long',
      path: ['value'],
      value: { kind: 'excerpt', value: at(1001) },
    });
    expectRejectedAt(evidenceSchema, {
      case: 'html trop long',
      path: ['html'],
      value: { kind: 'element', selector: 'img', html: at(1001) },
    });
  });
});

describe('evidenceSchema : mesures', () => {
  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'refuse la valeur %s',
    (value) => {
      expectRejectedAt(evidenceSchema, {
        case: 'mesure non finie',
        path: ['value'],
        value: { kind: 'measure', name: 'contraste', value },
      });
    },
  );
});

describe('findingSchema : constats construits en code', () => {
  it("n'ajoute ni statut ni identifiant au constat validé", () => {
    const parsed = findingSchema.parse(baseFinding);
    expect(Object.keys(parsed).sort()).toEqual(
      ['criterion', 'detector', 'evidence', 'level', 'message', 'ruleId'].sort(),
    );
  });

  it('accepte une capture placée avant la preuve qui localise', () => {
    const value = {
      ...baseFinding,
      evidence: [
        { kind: 'screenshot', ref: 'captures/a.png' },
        { kind: 'measure', name: 'contraste', value: 2.1 },
      ],
    };
    expect(findingSchema.safeParse(value).success).toBe(true);
  });
});

describe('types déduits', () => {
  it('Level est une union de littéraux', () => {
    expectTypeOf<Level>().toEqualTypeOf<'certain' | 'ai' | 'review'>();
  });

  it('Evidence se distingue par kind', () => {
    expectTypeOf<Extract<Evidence, { kind: 'element' }>>().toHaveProperty('selector');
    expectTypeOf<Extract<Evidence, { kind: 'measure' }>['value']>().toEqualTypeOf<number>();
    expectTypeOf<Evidence['kind']>().toEqualTypeOf<
      'element' | 'excerpt' | 'measure' | 'screenshot'
    >();
  });

  it("Finding n'a ni status ni id", () => {
    expectTypeOf<Finding>().not.toHaveProperty('status');
    expectTypeOf<Finding>().not.toHaveProperty('id');
    expectTypeOf<Finding['evidence']>().toEqualTypeOf<Evidence[]>();
  });
});
