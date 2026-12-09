import { describe, expect, it } from 'vitest';
import { createTextSpacingDetector, createTextZoomDetector } from './text-fit-detectors.ts';

const identity = ({ id, version, kind, criteria }: ReturnType<typeof createTextZoomDetector>) => ({
  id,
  version,
  kind,
  criteria,
});

describe('détecteurs text-zoom et text-spacing : identité', () => {
  it('text-zoom : version 1.1.0, dynamique, couvre 10.4', () => {
    expect(identity(createTextZoomDetector())).toEqual({
      id: 'text-zoom',
      version: '1.1.0',
      kind: 'dynamic',
      criteria: ['10.4'],
    });
  });

  it('text-spacing : version 1.1.0, dynamique, couvre 10.12', () => {
    expect(identity(createTextSpacingDetector())).toEqual({
      id: 'text-spacing',
      version: '1.1.0',
      kind: 'dynamic',
      criteria: ['10.12'],
    });
  });
});
