import { describe, expect, it } from 'vitest';
import { compareCriterionIds, compareTestIds } from './index.ts';

describe('compareCriterionIds', () => {
  it.each([
    ['1.9', '1.10'],
    ['1.10', '2.1'],
    ['9.1', '10.1'],
    ['10.2', '10.11'],
    ['13.12', '?'],
  ])('%s avant %s', (a, b) => {
    expect(compareCriterionIds(a, b)).toBeLessThan(0);
    expect(compareCriterionIds(b, a)).toBeGreaterThan(0);
  });

  it.each(['1.1', '10.11', '?'])('%s égal à lui-même', (id) => {
    expect(compareCriterionIds(id, id)).toBe(0);
  });

  it('trie une liste dans l’ordre du référentiel', () => {
    const ids = ['?', '10.1', '1.10', '2.1', '1.2', '1.9', '9.1'];
    expect([...ids].sort(compareCriterionIds)).toEqual([
      '1.2',
      '1.9',
      '1.10',
      '2.1',
      '9.1',
      '10.1',
      '?',
    ]);
  });
});

describe('compareTestIds', () => {
  it.each([
    ['1.6.9', '1.6.10'],
    ['1.6.10', '1.7.1'],
    ['1.10.1', '2.1.1'],
    ['9.1.1', '10.1.1'],
  ])('%s avant %s', (a, b) => {
    expect(compareTestIds(a, b)).toBeLessThan(0);
    expect(compareTestIds(b, a)).toBeGreaterThan(0);
  });

  it('égalité', () => {
    expect(compareTestIds('1.6.10', '1.6.10')).toBe(0);
  });
});
