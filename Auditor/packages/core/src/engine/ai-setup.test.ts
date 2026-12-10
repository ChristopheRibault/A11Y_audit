import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createFakeLlmClient,
  createLlmClient,
  createLlmGateway,
  AI_TEXT_ATTEMPT_TIMEOUT_MS,
  JUDGE_RESPONSE_SCHEMA,
  type LlmGatewayOptions,
  type LlmClientConfig,
  type FakeLlmClient,
} from '../index.ts';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  defaultAiBudgetUsd,
  setupAi,
  type AiOptions,
  type AiSetup,
  type EngineEnv,
} from './ai-setup.ts';

const DEFAULTS: AiOptions = { enabled: true, cache: true, budgetUsd: 1 };
const KEY = 'sk-secret-0123456789';
/** Réponse valide pour le schéma des jugements (aucun élément). */
const ANSWER = JSON.stringify({ items: [] });

/** Dépendances factices : enregistre les configurations reçues, rend un client factice. */
function fakeDeps(responses: string[] = []) {
  const configs: LlmClientConfig[] = [];
  const clients: FakeLlmClient[] = [];
  return {
    configs,
    clients,
    deps: {
      homeDir: '/home/auditrice',
      createClient(config: LlmClientConfig) {
        configs.push(config);
        const client = createFakeLlmClient({
          model: config.model ?? 'claude-opus-5-5',
          responses,
        });
        clients.push(client);
        return client;
      },
    },
  };
}

function enabled(setup: AiSetup): Extract<AiSetup, { kind: 'enabled' }> {
  if (setup.kind !== 'enabled') throw new Error(`IA non prête : ${JSON.stringify(setup)}`);
  return setup;
}

async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'a11y-ai-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

describe('setupAi : désactivée', () => {
  it('--no-ai : aucun client créé, même configurée', () => {
    const { deps, configs } = fakeDeps();
    const setup = setupAi(
      { ...DEFAULTS, enabled: false },
      { A11Y_LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: KEY },
      deps,
    );
    expect(setup).toEqual({
      kind: 'disabled',
      reason: '--no-ai',
      notice: 'IA désactivée (--no-ai).',
    });
    expect(configs).toEqual([]);
  });

  it.each<[string, EngineEnv]>([
    ['aucune variable', {}],
    ['variables vides', { A11Y_LLM_PROVIDER: '', ANTHROPIC_API_KEY: '' }],
    ['modèle seul', { A11Y_LLM_MODEL: 'claude-haiku-5-5' }],
  ])('aucun fournisseur (%s) : message qui dit comment l’activer', (_, env) => {
    const { deps, configs } = fakeDeps();
    expect(setupAi(DEFAULTS, env, deps)).toEqual({
      kind: 'disabled',
      reason: 'aucun fournisseur configuré',
      notice:
        'IA désactivée : aucun fournisseur configuré (A11Y_LLM_PROVIDER ou ANTHROPIC_API_KEY).',
    });
    expect(configs).toEqual([]);
  });
});

describe('setupAi : configuration du client', () => {
  it('ANTHROPIC_API_KEY seule : Anthropic, clé transmise', () => {
    const { deps, configs } = fakeDeps();
    const setup = enabled(setupAi(DEFAULTS, { ANTHROPIC_API_KEY: KEY }, deps));
    expect(configs).toEqual([{ provider: 'anthropic', apiKey: KEY }]);
    expect(setup.gateway).toMatchObject({ provider: 'fake', model: 'claude-opus-5-5' });
  });

  it('Anthropic : modèle, effort, adresse ; A11Y_LLM_API_KEY prioritaire', () => {
    const { deps, configs } = fakeDeps();
    setupAi(
      DEFAULTS,
      {
        A11Y_LLM_PROVIDER: 'anthropic',
        A11Y_LLM_MODEL: 'claude-haiku-5-5',
        A11Y_LLM_EFFORT: 'medium',
        A11Y_LLM_BASE_URL: 'https://passerelle.example/',
        A11Y_LLM_API_KEY: 'cle-a11y',
        ANTHROPIC_API_KEY: KEY,
      },
      deps,
    );
    expect(configs).toEqual([
      {
        provider: 'anthropic',
        model: 'claude-haiku-5-5',
        effort: 'medium',
        baseUrl: 'https://passerelle.example/',
        apiKey: 'cle-a11y',
      },
    ]);
  });

  it('compatible OpenAI : adresse, modèle, clé ; ANTHROPIC_API_KEY ignorée ; variables vides ignorées', () => {
    const { deps, configs } = fakeDeps();
    setupAi(
      DEFAULTS,
      {
        A11Y_LLM_PROVIDER: 'openai-compatible',
        A11Y_LLM_BASE_URL: 'http://localhost:11434/v1',
        A11Y_LLM_MODEL: 'mistral-small',
        A11Y_LLM_EFFORT: '',
        A11Y_LLM_PRICE_INPUT: '0',
        A11Y_LLM_PRICE_OUTPUT: '0',
        ANTHROPIC_API_KEY: KEY,
      },
      deps,
    );
    expect(configs).toEqual([
      {
        provider: 'openai-compatible',
        baseUrl: 'http://localhost:11434/v1',
        model: 'mistral-small',
      },
    ]);
  });
});

describe('setupAi : budget et prix', () => {
  it('plafond de l’option, rien de dépensé', () => {
    const { deps } = fakeDeps();
    const setup = enabled(
      setupAi({ ...DEFAULTS, budgetUsd: 2.5 }, { ANTHROPIC_API_KEY: KEY }, deps),
    );
    expect(setup.budget.maxUsd).toBe(2.5);
    expect(setup.budget.spentUsd).toBe(0);
  });

  it('modèle hors table : prix lus dans l’environnement et appliqués', async () => {
    const client = createFakeLlmClient({
      model: 'mistral-small',
      responses: [{ text: ANSWER, inputTokens: 1_000_000, outputTokens: 1_000_000 }],
    });
    const setup = enabled(
      setupAi(
        { ...DEFAULTS, cache: false },
        {
          A11Y_LLM_PROVIDER: 'openai-compatible',
          A11Y_LLM_BASE_URL: 'http://localhost:11434/v1',
          A11Y_LLM_MODEL: 'mistral-small',
          A11Y_LLM_PRICE_INPUT: '2',
          A11Y_LLM_PRICE_OUTPUT: '6',
        },
        { homeDir: '/home/auditrice', createClient: () => client },
      ),
    );
    const result = await setup.gateway.ask({
      system: 's',
      user: 'u',
      schema: JUDGE_RESPONSE_SCHEMA,
    });
    expect(result.ok).toBe(true);
    expect(setup.budget.spentUsd).toBe(8);
  });

  it.each<[string, EngineEnv, RegExp]>([
    [
      'modèle hors table sans prix',
      {
        A11Y_LLM_PROVIDER: 'openai-compatible',
        A11Y_LLM_BASE_URL: 'http://localhost:11434/v1',
        A11Y_LLM_MODEL: 'mistral-small',
      },
      /mistral-small.*A11Y_LLM_PRICE_INPUT.*A11Y_LLM_PRICE_OUTPUT/,
    ],
    [
      'un seul prix',
      { ANTHROPIC_API_KEY: KEY, A11Y_LLM_PRICE_INPUT: '1' },
      /A11Y_LLM_PRICE_INPUT et A11Y_LLM_PRICE_OUTPUT vont ensemble/,
    ],
    [
      'prix illisible',
      { ANTHROPIC_API_KEY: KEY, A11Y_LLM_PRICE_INPUT: 'abc', A11Y_LLM_PRICE_OUTPUT: '1' },
      /^A11Y_LLM_PRICE_INPUT : nombre positif ou nul attendu, reçu « abc »\.$/,
    ],
    [
      'prix négatif',
      { ANTHROPIC_API_KEY: KEY, A11Y_LLM_PRICE_INPUT: '1', A11Y_LLM_PRICE_OUTPUT: '-2' },
      /^A11Y_LLM_PRICE_OUTPUT : nombre positif ou nul attendu, reçu « -2 »\.$/,
    ],
  ])('%s : configuration invalide', (_, env, message) => {
    const { deps } = fakeDeps();
    const setup = setupAi(DEFAULTS, env, deps);
    expect(setup.kind).toBe('invalid');
    expect(setup.kind === 'invalid' ? setup.message : '').toMatch(message);
  });
});

describe('setupAi : configuration refusée par le vrai client (sans réseau)', () => {
  it.each<[string, EngineEnv]>([
    ['fournisseur inconnu', { A11Y_LLM_PROVIDER: 'gpt', A11Y_LLM_API_KEY: KEY }],
    [
      'adresse non HTTP',
      { A11Y_LLM_PROVIDER: 'anthropic', A11Y_LLM_BASE_URL: 'ftp://x', ANTHROPIC_API_KEY: KEY },
    ],
    [
      'effort inconnu',
      { A11Y_LLM_PROVIDER: 'anthropic', A11Y_LLM_EFFORT: 'turbo', A11Y_LLM_API_KEY: KEY },
    ],
    [
      'compatible OpenAI sans adresse',
      { A11Y_LLM_PROVIDER: 'openai-compatible', A11Y_LLM_MODEL: 'm', A11Y_LLM_API_KEY: KEY },
    ],
  ])('%s : invalide, message sans la clé', (_, env) => {
    const setup = setupAi(DEFAULTS, env, {
      homeDir: '/home/auditrice',
      createClient: createLlmClient,
    });
    expect(setup.kind).toBe('invalid');
    const message = setup.kind === 'invalid' ? setup.message : '';
    expect(message).toMatch(/^Configuration LLM invalide/);
    expect(message).not.toContain(KEY);
  });
});

describe('setupAi : cache', () => {
  it('par défaut : ~/.cache/a11y-auditor/llm', () => {
    const { deps } = fakeDeps();
    expect(enabled(setupAi(DEFAULTS, { ANTHROPIC_API_KEY: KEY }, deps)).cacheDir).toBe(
      join('/home/auditrice', '.cache', 'a11y-auditor', 'llm'),
    );
  });

  it('A11Y_LLM_CACHE_DIR : dossier choisi ; réponse écrite puis relue sans appel', async () => {
    const dir = await temporaryDir();
    const { deps, clients } = fakeDeps([ANSWER]);
    const setup = enabled(
      setupAi(DEFAULTS, { ANTHROPIC_API_KEY: KEY, A11Y_LLM_CACHE_DIR: dir }, deps),
    );
    expect(setup.cacheDir).toBe(dir);
    const request = { system: 's', user: 'u', schema: JUDGE_RESPONSE_SCHEMA };
    expect(await setup.gateway.ask(request)).toMatchObject({ ok: true, cached: false });
    expect(await setup.gateway.ask(request)).toMatchObject({ ok: true, cached: true });
    expect(clients[0]?.requests).toHaveLength(1);
    expect((await readdir(dir)).length).toBe(1);
  });

  it('--no-cache : aucun cache, rien d’écrit', async () => {
    const dir = await temporaryDir();
    const { deps, clients } = fakeDeps([ANSWER, ANSWER]);
    const setup = enabled(
      setupAi(
        { ...DEFAULTS, cache: false },
        { ANTHROPIC_API_KEY: KEY, A11Y_LLM_CACHE_DIR: dir },
        deps,
      ),
    );
    expect(setup.cacheDir).toBeNull();
    const request = { system: 's', user: 'u', schema: JUDGE_RESPONSE_SCHEMA };
    await setup.gateway.ask(request);
    expect(await setup.gateway.ask(request)).toMatchObject({ ok: true, cached: false });
    expect(clients[0]?.requests).toHaveLength(2);
    expect(await readdir(dir)).toEqual([]);
  });
});

describe('setupAi : passerelle', () => {
  it('délai d’une tentative : 90 s (réponses longues des détecteurs IA)', () => {
    const received: LlmGatewayOptions[] = [];
    const { deps } = fakeDeps();
    const setup = setupAi(
      DEFAULTS,
      { ANTHROPIC_API_KEY: KEY },
      {
        ...deps,
        createGateway(client, options) {
          received.push(options);
          return createLlmGateway(client, options);
        },
      },
    );
    expect(setup.kind).toBe('enabled');
    expect(received).toHaveLength(1);
    expect(received[0]?.timeoutMs).toBe(AI_TEXT_ATTEMPT_TIMEOUT_MS);
    expect(AI_TEXT_ATTEMPT_TIMEOUT_MS).toBe(90_000);
  });
});

// Étape 4.1 : plafond par défaut selon la taille de l'échantillon.
describe('defaultAiBudgetUsd', () => {
  it.each([
    [1, 1],
    [4, 1],
    [5, 1.25],
    [10, 2.5],
    [50, 12.5],
  ])('%i page(s) : %f $ (0,25 $ par page, au moins 1 $)', (pages, expected) => {
    expect(defaultAiBudgetUsd(pages)).toBe(expected);
  });
});
