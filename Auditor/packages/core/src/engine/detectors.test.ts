import { describe, expect, it } from 'vitest';
import { createFakeLlmClient, createLlmBudget, createLlmGateway } from '../llm/index.ts';
import { createStandardDetectors, createStandardSampleDetectors, type AiSetup } from './index.ts';

const DISABLED: AiSetup = { kind: 'disabled', reason: 'test', notice: 'test' };

function enabled(): AiSetup {
  const budget = createLlmBudget(1);
  const client = createFakeLlmClient({ model: 'mini', responses: [] });
  return {
    kind: 'enabled',
    gateway: createLlmGateway(client, {
      budget,
      pricing: { mini: { inputPerMTok: 0, outputPerMTok: 0 } },
    }),
    budget,
    cacheDir: null,
  };
}

/** Les 13 détecteurs de page, dans l'ordre de la CLI (spec 1.5 à 2.7). */
const PAGE_DETECTORS = [
  'axe',
  'html-checks',
  'nu-html',
  'dom-inventory',
  'keyboard',
  'skip-link',
  'reflow',
  'focus-visible',
  'text-zoom',
  'text-spacing',
  'new-window',
  'orientation',
  'autoplay',
];

describe('moteur standard (spec 5.2, §3)', () => {
  it('IA désactivée : les 13 détecteurs de page, dans l’ordre', () => {
    expect(createStandardDetectors(DISABLED).map((d) => d.id)).toEqual(PAGE_DETECTORS);
  });

  it('IA invalide : aucun détecteur IA', () => {
    const invalid: AiSetup = { kind: 'invalid', message: 'x' };
    expect(createStandardDetectors(invalid).map((d) => d.id)).toEqual(PAGE_DETECTORS);
  });

  it('IA active : les 4 détecteurs IA en dernier, au nom du modèle', () => {
    const detectors = createStandardDetectors(enabled());
    expect(detectors.map((d) => d.id)).toEqual([
      ...PAGE_DETECTORS,
      'ai-image-alt',
      'ai-link',
      'ai-page-title',
      'ai-field-label',
    ]);
    expect(detectors.at(-1)?.version).toMatch(/\/fake\/mini$/);
  });

  it('détecteurs neufs à chaque appel (aucun état partagé entre deux audits)', () => {
    const [first] = createStandardDetectors(DISABLED);
    const [second] = createStandardDetectors(DISABLED);
    expect(first).not.toBe(second);
  });

  it('détecteur d’échantillon : site-consistency', () => {
    expect(createStandardSampleDetectors().map((d) => d.id)).toEqual(['site-consistency']);
  });
});
