import { describe, expect, it } from 'vitest';
import { createNewWindowDetector } from './new-window-detector.ts';

describe('détecteur new-window : identité', () => {
  it('version 1.0.0, dynamique, couvre 13.2', () => {
    const { id, version, kind, criteria } = createNewWindowDetector();
    expect({ id, version, kind, criteria }).toEqual({
      id: 'new-window',
      version: '1.0.0',
      kind: 'dynamic',
      criteria: ['13.2'],
    });
  });
});
