import { describe, expect, it } from 'vitest';
import { createFocusVisibleDetector } from './focus-visible-detector.ts';

describe('createFocusVisibleDetector : identité', () => {
  it('id focus-visible, version 1.0.0, dynamique, couvre 10.7', () => {
    const { id, version, kind, criteria } = createFocusVisibleDetector();
    expect({ id, version, kind, criteria }).toEqual({
      id: 'focus-visible',
      version: '1.0.0',
      kind: 'dynamic',
      criteria: ['10.7'],
    });
  });
});
