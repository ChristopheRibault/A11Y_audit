import { describe, expect, it } from 'vitest';
import { createKeyboardDetector } from './keyboard-detector.ts';

describe('createKeyboardDetector : identité', () => {
  it('id keyboard, version 1.0.0, dynamique, couvre le seul 12.9 (7.3 : constats indicatifs)', () => {
    const { id, version, kind, criteria } = createKeyboardDetector();
    expect({ id, version, kind, criteria }).toEqual({
      id: 'keyboard',
      version: '1.0.0',
      kind: 'dynamic',
      criteria: ['12.9'],
    });
  });
});
