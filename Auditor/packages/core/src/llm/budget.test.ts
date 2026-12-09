import { describe, expect, it } from 'vitest';
import { createLlmBudget } from './budget.ts';

describe('createLlmBudget', () => {
  it('dépense cumulée, reste, plafond non atteint', () => {
    const budget = createLlmBudget(1);
    budget.add(0.25);
    budget.add(0.5);
    expect([budget.maxUsd, budget.spentUsd, budget.remainingUsd, budget.exhausted]).toEqual([
      1,
      0.75,
      0.25,
      false,
    ]);
  });

  it('plafond atteint : épuisé', () => {
    const budget = createLlmBudget(1);
    budget.add(1);
    expect(budget.exhausted).toBe(true);
  });

  it('dépassé (contrôle après coup) : épuisé, reste nul', () => {
    const budget = createLlmBudget(1);
    budget.add(1.4);
    expect([budget.spentUsd, budget.remainingUsd, budget.exhausted]).toEqual([1.4, 0, true]);
  });

  it('plafond 0 : épuisé d’emblée (aucun appel)', () => {
    expect(createLlmBudget(0).exhausted).toBe(true);
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY])('plafond %s : refusé', (max) => {
    expect(() => createLlmBudget(max)).toThrow(RangeError);
  });

  it('coût négatif ou non fini : refusé', () => {
    const budget = createLlmBudget(1);
    expect(() => {
      budget.add(-0.1);
    }).toThrow(RangeError);
    expect(() => {
      budget.add(Number.NaN);
    }).toThrow(RangeError);
  });
});
