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

describe('API publique : détecteurs IA sur le texte', () => {
  it('exporte les détecteurs, les tâches, la demande, le schéma de réponse et la conversion', async () => {
    const api = await import('./index.ts');
    expect(Object.keys(api)).toEqual(
      expect.arrayContaining([
        'createAiTextDetectors',
        'AI_TEXT_TASKS',
        'AI_TEXT_DETECTOR_VERSION',
        'AI_TEXT_TIMEOUT_MS',
        'AI_TEXT_ATTEMPT_TIMEOUT_MS',
        'buildJudgeRequest',
        'JUDGE_RESPONSE_SCHEMA',
        'verdictsToResult',
      ]),
    );
  });
});

describe('API publique : audit de plusieurs pages', () => {
  it('exporte le plan, l’audit, l’agrégation et le rapport d’échantillon', async () => {
    const api = await import('./index.ts');
    expect(Object.keys(api)).toEqual(
      expect.arrayContaining([
        'parseAuditPlan',
        'planFromUrls',
        'pageIdOf',
        'PAGE_TYPES',
        'MAX_PLAN_PAGES',
        'auditSample',
        'aggregateSample',
        'buildSampleJsonReport',
        'SAMPLE_REPORT_FORMAT',
        'SAMPLE_REPORT_FORMAT_VERSION',
      ]),
    );
  });
});

describe('API publique : critères inter-pages (étape 4.2)', () => {
  it('exporte le détecteur d’échantillon, son relevé, ses analyses et l’orchestration', async () => {
    const api = await import('./index.ts');
    expect(Object.keys(api)).toEqual(
      expect.arrayContaining([
        'createSiteConsistencyDetector',
        'SITE_CONSISTENCY_DETECTOR_ID',
        'collectSiteFeatures',
        'analyzeSiteConsistency',
        'analyzeNavigationSystems',
        'analyzeNavigationConsistency',
        'analyzeAccessConsistency',
        'analyzeLabelConsistency',
        'classifyNavBlock',
        'functionKey',
        'normalizeLabel',
        'runSampleAnalyses',
        'DEFAULT_PAGE_GROUP',
      ]),
    );
  });
});
