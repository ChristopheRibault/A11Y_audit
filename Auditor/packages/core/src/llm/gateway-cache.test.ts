import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createLlmBudget } from './budget.ts';
import { llmCacheKey } from './cache-key.ts';
import { createMemoryLlmCache, type LlmCache } from './cache.ts';
import { LlmError } from './errors.ts';
import { createFakeLlmClient, type FakeLlmResponse } from './fake-client.ts';
import { createLlmGateway } from './gateway.ts';

const SCHEMA = z.object({ verdict: z.string() });
const VALID = '{"verdict":"pertinent"}';
const PRICING = { 'fake-model': { inputPerMTok: 1, outputPerMTok: 1 } };
const REQUEST = { system: 'Consigne', user: 'Extraits', schema: SCHEMA };

function setup(
  responses: FakeLlmResponse[],
  options: {
    cache?: LlmCache;
    budgetUsd?: number;
    identity?: string;
    maxOutputTokens?: number;
  } = {},
) {
  const client = createFakeLlmClient({ responses, identity: options.identity });
  const cache = options.cache ?? createMemoryLlmCache();
  const budget = createLlmBudget(options.budgetUsd ?? 10);
  const gateway = createLlmGateway(client, {
    budget,
    cache,
    pricing: PRICING,
    maxOutputTokens: options.maxOutputTokens,
    sleep: () => Promise.resolve(),
  });
  return { client, cache, budget, gateway };
}

/** Clé que la passerelle doit calculer pour REQUEST (4 000 jetons par défaut). */
function keyOf(identity: string, schema: z.ZodType = SCHEMA) {
  return llmCacheKey({
    client: identity,
    system: REQUEST.system,
    user: REQUEST.user,
    jsonSchema: z.toJSONSchema(schema),
    maxOutputTokens: 4000,
  });
}

describe('createLlmGateway avec cache : réponse connue', () => {
  it('1re demande : appel et écriture ; 2e identique : aucun appel, cached, budget inchangé', async () => {
    const { client, budget, gateway } = setup([
      { text: VALID, inputTokens: 1_000_000, outputTokens: 0 },
    ]);
    const first = await gateway.ask(REQUEST);
    expect(first).toMatchObject({ ok: true, cached: false, warnings: [] });
    expect(first.calls).toHaveLength(1);
    const second = await gateway.ask(REQUEST);
    expect(second).toEqual({
      ok: true,
      value: { verdict: 'pertinent' },
      calls: [],
      cached: true,
      warnings: [],
    });
    expect(client.requests).toHaveLength(1);
    expect(budget.spentUsd).toBe(1);
  });

  it('entrée écrite sous la clé de la demande : valeur validée, modèle, date ISO', async () => {
    const { cache, gateway } = setup([{ text: VALID, model: 'claude-opus-4-8' }]);
    await gateway.ask(REQUEST);
    const entry = await cache.get(keyOf('fake|fake-model'));
    expect(entry).toEqual({
      value: { verdict: 'pertinent' },
      model: 'claude-opus-4-8',
      createdAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/) as string,
    });
  });

  it('réponse en cache rendue même budget épuisé', async () => {
    const cache = createMemoryLlmCache();
    await cache.set(keyOf('fake|fake-model'), {
      value: { verdict: 'en cache' },
      model: 'fake-model',
      createdAt: new Date().toISOString(),
    });
    const { client, gateway } = setup([VALID], { cache, budgetUsd: 0 });
    expect(await gateway.ask(REQUEST)).toMatchObject({
      ok: true,
      value: { verdict: 'en cache' },
      cached: true,
    });
    expect(client.requests).toHaveLength(0);
  });

  it('succès à la 2e tentative : écrit', async () => {
    const { client, gateway } = setup(['pas de JSON', VALID]);
    await gateway.ask(REQUEST);
    expect((await gateway.ask(REQUEST)).cached).toBe(true);
    expect(client.requests).toHaveLength(2);
  });
});

describe('createLlmGateway avec cache : demande différente', () => {
  it.each([
    ['consigne', { ...REQUEST, system: 'Autre consigne' }],
    ['extraits', { ...REQUEST, user: 'Autres extraits' }],
    ['schéma', { ...REQUEST, schema: z.object({ verdict: z.string(), raison: z.string() }) }],
  ])('%s différent(e) : nouvel appel', async (_case, other) => {
    const { client, gateway } = setup([VALID, '{"verdict":"x","raison":"y"}']);
    await gateway.ask(REQUEST);
    expect((await gateway.ask(other)).cached).toBe(false);
    expect(client.requests).toHaveLength(2);
  });

  it('identité du client différente (cache partagé) : nouvel appel', async () => {
    const cache = createMemoryLlmCache();
    const first = setup([VALID], { cache, identity: 'fake|a' });
    const second = setup([VALID], { cache, identity: 'fake|b' });
    await first.gateway.ask(REQUEST);
    expect((await second.gateway.ask(REQUEST)).cached).toBe(false);
    expect(second.client.requests).toHaveLength(1);
  });

  it('maxOutputTokens différent (cache partagé) : nouvel appel', async () => {
    const cache = createMemoryLlmCache();
    await setup([VALID], { cache }).gateway.ask(REQUEST);
    const other = setup([VALID], { cache, maxOutputTokens: 800 });
    expect((await other.gateway.ask(REQUEST)).cached).toBe(false);
  });
});

describe('createLlmGateway avec cache : échecs jamais écrits', () => {
  it.each<[string, FakeLlmResponse[], number]>([
    ['invalid_response', ['x', 'x'], 10],
    ['auth', [new LlmError('auth', 'clé refusée')], 10],
    ['budget_exceeded', [VALID], 0],
  ])('%s : rien en cache', async (_case, responses, budgetUsd) => {
    const { cache, gateway } = setup(responses, { budgetUsd });
    expect((await gateway.ask(REQUEST)).ok).toBe(false);
    expect(await cache.get(keyOf('fake|fake-model'))).toBeUndefined();
  });
});

describe('createLlmGateway avec cache : entrées et pannes', () => {
  it('entrée refusée par le schéma (raffinement) : appel, avertissement, entrée remplacée', async () => {
    const schema = z.object({ verdict: z.string() }).refine((v) => v.verdict !== 'interdit');
    const cache = createMemoryLlmCache();
    await cache.set(keyOf('fake|fake-model', schema), {
      value: { verdict: 'interdit' },
      model: 'fake-model',
      createdAt: new Date().toISOString(),
    });
    const { client, gateway } = setup([VALID], { cache });
    const result = await gateway.ask({ ...REQUEST, schema });
    expect(result).toMatchObject({ ok: true, value: { verdict: 'pertinent' }, cached: false });
    expect(result.warnings).toEqual([expect.stringContaining('Cache LLM')]);
    expect(client.requests).toHaveLength(1);
    expect((await cache.get(keyOf('fake|fake-model', schema)))?.value).toEqual({
      verdict: 'pertinent',
    });
  });

  it('lecture qui lève : résultat normal, avertissement « illisible »', async () => {
    const cache: LlmCache = {
      get: () => Promise.reject(new Error('disque absent')),
      set: () => Promise.resolve(),
    };
    const { gateway } = setup([VALID], { cache });
    const result = await gateway.ask(REQUEST);
    expect(result).toMatchObject({ ok: true, cached: false });
    expect(result.warnings).toEqual([expect.stringMatching(/Cache LLM illisible.*disque absent/)]);
  });

  it('écriture qui lève : résultat normal, avertissement « non écrit »', async () => {
    const cache: LlmCache = {
      get: () => Promise.resolve(undefined),
      set: () => Promise.reject(new Error('disque plein')),
    };
    const { gateway } = setup([VALID], { cache });
    const result = await gateway.ask(REQUEST);
    expect(result).toMatchObject({ ok: true, value: { verdict: 'pertinent' } });
    expect(result.warnings).toEqual([expect.stringMatching(/Cache LLM non écrit.*disque plein/)]);
  });

  it('sans cache : cached false, aucun avertissement', async () => {
    const client = createFakeLlmClient({ responses: [VALID, VALID] });
    const gateway = createLlmGateway(client, { budget: createLlmBudget(1), pricing: PRICING });
    expect(await gateway.ask(REQUEST)).toMatchObject({ ok: true, cached: false, warnings: [] });
    expect((await gateway.ask(REQUEST)).cached).toBe(false);
    expect(client.requests).toHaveLength(2);
  });

  it('échec : cached false et avertissements présents aussi', async () => {
    const { gateway } = setup([new LlmError('auth', 'a')]);
    expect(await gateway.ask(REQUEST)).toMatchObject({ ok: false, cached: false, warnings: [] });
  });
});
