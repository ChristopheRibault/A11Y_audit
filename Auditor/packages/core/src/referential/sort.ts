import type { CriterionId, TestId } from '../model/index.ts';

/** Compare deux identifiants numériques segment par segment (`1.9` < `1.10`). */
function compareNumericIds(a: string, b: string): number {
  const left = a.split('.').map(Number);
  const right = b.split('.').map(Number);
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** Ordre du référentiel : `1.9` < `1.10` < `2.1` ; `?` (règle non rattachée) après tous les critères. */
export function compareCriterionIds(a: CriterionId, b: CriterionId): number {
  if (a === b) return 0;
  if (a === '?') return 1;
  if (b === '?') return -1;
  return compareNumericIds(a, b);
}

/** Ordre du référentiel : `1.6.9` < `1.6.10` < `1.7.1`. */
export function compareTestIds(a: TestId, b: TestId): number {
  return compareNumericIds(a, b);
}
