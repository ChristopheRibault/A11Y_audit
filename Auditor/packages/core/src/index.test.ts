import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { engine } from './index.ts';

describe('engine', () => {
  it('porte le nom du paquet core', () => {
    expect(engine.name).toBe('@a11y-auditor/core');
  });

  it('porte la version déclarée dans package.json', () => {
    expect(engine.version).toBe(pkg.version);
  });
});

describe('API publique : passerelle LLM', () => {
  it('exporte passerelle, budget, clients et erreurs', async () => {
    const api = await import('./index.ts');
    expect(Object.keys(api)).toEqual(
      expect.arrayContaining([
        'createLlmGateway',
        'createLlmBudget',
        'createLlmClient',
        'createAnthropicClient',
        'createOpenAiCompatibleClient',
        'createFakeLlmClient',
        'LlmError',
        'LlmConfigError',
        'UnknownModelPriceError',
        'llmCacheKey',
        'createMemoryLlmCache',
        'createFileLlmCache',
        'InvalidLlmCacheKeyError',
      ]),
    );
  });
});

describe('API publique : extraction des éléments à juger', () => {
  it('exporte le relevé, la sélection et leur enchaînement', async () => {
    const api = await import('./index.ts');
    expect(Object.keys(api)).toEqual(
      expect.arrayContaining(['extractPageExcerpts', 'collectExcerpts', 'selectExcerpts']),
    );
  });
});
