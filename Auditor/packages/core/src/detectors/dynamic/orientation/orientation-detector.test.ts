import { describe, expect, it } from 'vitest';
import { createOrientationDetector } from './orientation-detector.ts';

describe('détecteur orientation : identité', () => {
  it('version 1.0.0, dynamique, couvre 13.9', () => {
    const { id, version, kind, criteria } = createOrientationDetector();
    expect({ id, version, kind, criteria }).toEqual({
      id: 'orientation',
      version: '1.0.0',
      kind: 'dynamic',
      criteria: ['13.9'],
    });
  });
});
