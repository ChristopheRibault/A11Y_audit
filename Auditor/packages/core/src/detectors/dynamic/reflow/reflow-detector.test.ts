import { describe, expect, it } from 'vitest';
import { createReflowDetector } from './reflow-detector.ts';

describe('createReflowDetector : identité', () => {
  it('id reflow, version 1.0.0, dynamique, couvre 10.11', () => {
    const { id, version, kind, criteria } = createReflowDetector();
    expect({ id, version, kind, criteria }).toEqual({
      id: 'reflow',
      version: '1.0.0',
      kind: 'dynamic',
      criteria: ['10.11'],
    });
  });
});
