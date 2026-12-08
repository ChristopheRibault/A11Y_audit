import { describe, expect, it } from 'vitest';
import { createSkipLinkDetector } from './skip-link-detector.ts';

describe('createSkipLinkDetector : identité', () => {
  it('id skip-link, version 1.0.0, dynamique, couvre 12.7', () => {
    const { id, version, kind, criteria } = createSkipLinkDetector();
    expect({ id, version, kind, criteria }).toEqual({
      id: 'skip-link',
      version: '1.0.0',
      kind: 'dynamic',
      criteria: ['12.7'],
    });
  });
});
