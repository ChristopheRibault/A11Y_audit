import { describe, expect, it } from 'vitest';
import { createHtmlChecksDetector } from './html-checks-detector.ts';

describe('createHtmlChecksDetector', () => {
  it('identité : id html-checks, statique, version 1.0.0', () => {
    expect(createHtmlChecksDetector()).toMatchObject({
      id: 'html-checks',
      kind: 'static',
      version: '1.0.0',
    });
  });

  it('couverture : 8.1 seulement (le contrôle du placeholder ne vérifie qu’un cas du 11.1)', () => {
    expect(createHtmlChecksDetector().criteria).toEqual(['8.1']);
  });
});
