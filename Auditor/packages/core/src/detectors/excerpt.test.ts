import { describe, expect, it } from 'vitest';
import { MAX_EXCERPT_LENGTH } from '../model/index.ts';
import { truncateExcerpt } from './excerpt.ts';

describe('truncateExcerpt', () => {
  it('défaut : MAX_EXCERPT_LENGTH caractères, « … » compris', () => {
    const cut = truncateExcerpt('x'.repeat(MAX_EXCERPT_LENGTH + 5));
    expect(cut).toHaveLength(MAX_EXCERPT_LENGTH);
    expect(cut.endsWith('…')).toBe(true);
    expect(truncateExcerpt('court')).toBe('court');
  });

  it('longueur choisie', () => {
    expect(truncateExcerpt('abcdef', 4)).toBe('abc…');
    expect(truncateExcerpt('abcd', 4)).toBe('abcd');
  });
});
