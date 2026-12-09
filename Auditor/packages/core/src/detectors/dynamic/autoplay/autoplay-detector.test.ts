import { describe, expect, it } from 'vitest';
import { createAutoplayDetector } from './autoplay-detector.ts';

describe('détecteur autoplay : identité', () => {
  it('version 1.0.0, dynamique, couvre 4.10', () => {
    const { id, version, kind, criteria } = createAutoplayDetector();
    expect({ id, version, kind, criteria }).toEqual({
      id: 'autoplay',
      version: '1.0.0',
      kind: 'dynamic',
      criteria: ['4.10'],
    });
  });
});
