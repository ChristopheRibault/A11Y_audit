import { describe, expect, it } from 'vitest';
import { retryAfterMsOf } from './errors.ts';

describe('retryAfterMsOf', () => {
  it.each([
    ['3', 3000],
    ['0.5', 500],
    ['0', 0],
  ])('« %s » secondes : %i ms', (value, ms) => {
    expect(retryAfterMsOf(value)).toBe(ms);
  });

  it.each([null, undefined, '', '  ', '-1', 'Wed, 21 Oct 2026 07:28:00 GMT'])(
    '%s : aucune durée',
    (value) => {
      expect(retryAfterMsOf(value)).toBeUndefined();
    },
  );
});
