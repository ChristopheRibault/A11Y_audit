import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createLlmBudget, type LlmBudget } from './budget.ts';
import { LlmError, UnknownModelPriceError, type LlmErrorKind } from './errors.ts';
import { createFakeLlmClient, type FakeLlmResponse } from './fake-client.ts';
import { createLlmGateway, type LlmGatewayOptions } from './gateway.ts';

const SCHEMA = z.object({ items: z.array(z.object({ id: z.string(), verdict: z.string() })) });
const VALID = '{"items":[{"id":"img-1","verdict":"pertinent"}]}';
const VALUE = { items: [{ id: 'img-1', verdict: 'pertinent' }] };

/** Prix du modèle factice : 1 $ / 2 $ par million de jetons. */
const PRICING = { 'fake-model': { inputPerMTok: 1, outputPerMTok: 2 } };

/** Passerelle sur un client factice ; les attentes entre tentatives sont relevées, pas subies. */
function setup(
  responses: FakeLlmResponse[],
  options: Partial<LlmGatewayOptions> & { model?: string; delayMs?: number } = {},
) {
  const { model, delayMs, ...rest } = options;
  const client = createFakeLlmClient({ model, responses, delayMs });
  const waits: number[] = [];
  const budget: LlmBudget = rest.budget ?? createLlmBudget(10);
  const gateway = createLlmGateway(client, {
    pricing: PRICING,
    sleep: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
    ...rest,
    budget,
  });
  return { client, gateway, waits, budget };
}

const ask = (gateway: ReturnType<typeof setup>['gateway']) =>
  gateway.ask({ system: 'Consigne', user: 'Extraits', schema: SCHEMA });

describe('createLlmGateway : réponse valide', () => {
  it('valeur validée et typée, un appel', async () => {
    const { gateway } = setup([VALID]);
    const result = await ask(gateway);
    expect(result).toMatchObject({ ok: true, value: VALUE });
    expect(result.calls).toHaveLength(1);
  });

  it('JSON entouré de texte : extrait de la première { à la dernière }', async () => {
    const { gateway } = setup([`Voici ma réponse :\n${VALID}\nBonne journée.`]);
    expect(await ask(gateway)).toMatchObject({ ok: true, value: VALUE });
  });

  it('réponse qui commence par [ : tableau lu en entier', async () => {
    const { gateway } = setup(['[{"id":"a"}]']);
    const result = await gateway.ask({
      system: 's',
      user: 'u',
      schema: z.array(z.object({ id: z.string() })),
    });
    expect(result).toMatchObject({ ok: true, value: [{ id: 'a' }] });
  });

  it('demande transmise : consigne, extraits, schéma JSON tiré du schéma Zod, 4 000 jetons de sortie', async () => {
    const { gateway, client } = setup([VALID]);
    await ask(gateway);
    expect(client.requests[0]).toMatchObject({
      system: 'Consigne',
      user: 'Extraits',
      jsonSchema: z.toJSONSchema(SCHEMA),
      maxOutputTokens: 4000,
    });
  });

  it('maxOutputTokens configurable', async () => {
    const { gateway, client } = setup([VALID], { maxOutputTokens: 800 });
    await ask(gateway);
    expect(client.requests[0]?.maxOutputTokens).toBe(800);
  });

  it('modèle et fournisseur du client exposés', () => {
    const { gateway } = setup([]);
    expect([gateway.provider, gateway.model]).toEqual(['fake', 'fake-model']);
  });
});

describe('createLlmGateway : réponse invalide', () => {
  it.each([
    ['JSON absent', 'Je ne peux pas répondre.'],
    ['JSON illisible', '{"items": [}'],
    ['refusé par le schéma', '{"items":"pas un tableau"}'],
  ])('%s : nouvelle tentative, puis invalid_response', async (_case, text) => {
    const { gateway, client } = setup([text, text]);
    const result = await ask(gateway);
    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid_response' } });
    expect(client.requests).toHaveLength(2);
  });

  it('cause Zod citée (chemin du champ)', async () => {
    const text = '{"items":"pas un tableau"}';
    const { gateway } = setup([text, text]);
    const result = await ask(gateway);
    expect(result.ok ? '' : result.error.message).toMatch(/\(items : /);
  });

  it('texte du modèle cité sur 200 caractères au plus', async () => {
    const text = `${'x'.repeat(150)}${'y'.repeat(350)}`;
    const { gateway } = setup([text, text]);
    const result = await ask(gateway);
    const message = result.ok ? '' : result.error.message;
    expect(message).toContain('x'.repeat(150));
    expect(message).not.toContain('y'.repeat(51));
  });

  it('succès à la deuxième tentative', async () => {
    const { gateway, client } = setup(['pas de JSON', VALID]);
    expect(await ask(gateway)).toMatchObject({ ok: true, value: VALUE });
    expect(client.requests).toHaveLength(2);
  });

  it('maxAttempts : 3 appels au plus', async () => {
    const { gateway, client } = setup(['x', 'x', 'x', VALID], { maxAttempts: 3 });
    expect((await ask(gateway)).ok).toBe(false);
    expect(client.requests).toHaveLength(3);
  });

  it('maxAttempts 1 : aucune nouvelle tentative', async () => {
    const { gateway, client } = setup(['x', VALID], { maxAttempts: 1 });
    expect((await ask(gateway)).ok).toBe(false);
    expect(client.requests).toHaveLength(1);
  });
});

describe('createLlmGateway : erreurs du fournisseur', () => {
  it.each<LlmErrorKind>(['auth', 'bad_request', 'refusal'])(
    '%s : rendue aussitôt, sans nouvelle tentative',
    async (kind) => {
      const { gateway, client } = setup([new LlmError(kind, `Erreur ${kind}`), VALID]);
      const result = await ask(gateway);
      expect(result).toMatchObject({ ok: false, error: { kind, message: `Erreur ${kind}` } });
      expect(client.requests).toHaveLength(1);
    },
  );

  it.each<LlmErrorKind>(['rate_limit', 'server', 'network', 'timeout', 'truncated'])(
    '%s : nouvelle tentative',
    async (kind) => {
      const { gateway, client } = setup([new LlmError(kind, kind), VALID]);
      expect(await ask(gateway)).toMatchObject({ ok: true, value: VALUE });
      expect(client.requests).toHaveLength(2);
    },
  );

  it('toutes les tentatives échouent : la dernière erreur', async () => {
    const { gateway } = setup([
      new LlmError('server', 'Première'),
      new LlmError('network', 'Seconde'),
    ]);
    expect(await ask(gateway)).toMatchObject({
      ok: false,
      error: { kind: 'network', message: 'Seconde' },
    });
  });

  it('exception inattendue du client : rendue comme erreur network, jamais levée', async () => {
    const client = createFakeLlmClient({ responses: [] });
    client.complete = () => Promise.reject(new TypeError('panne'));
    const gateway = createLlmGateway(client, {
      budget: createLlmBudget(1),
      pricing: PRICING,
      sleep: () => Promise.resolve(),
    });
    const result = await ask(gateway);
    expect(result).toMatchObject({ ok: false, error: { kind: 'network' } });
    expect(result.ok ? '' : result.error.message).toContain('panne');
  });

  it('délai par tentative dépassé : timeout (signal transmis au client)', async () => {
    const { gateway, client } = setup([VALID, VALID], { delayMs: 500, timeoutMs: 30 });
    const result = await ask(gateway);
    expect(result).toMatchObject({ ok: false, error: { kind: 'timeout' } });
    expect(client.requests).toHaveLength(2);
  });

  it('délai par défaut : 30 s (signal non encore échu à l’appel)', async () => {
    const { gateway, client } = setup([VALID]);
    await ask(gateway);
    expect(client.requests[0]?.signal.aborted).toBe(false);
  });
});

describe('createLlmGateway : attente entre deux tentatives', () => {
  it('1 s après une réponse invalide ou une erreur', async () => {
    const { gateway, waits } = setup(['x', new LlmError('server', 's'), VALID], { maxAttempts: 3 });
    await ask(gateway);
    expect(waits).toEqual([1000, 1000]);
  });

  it('rate_limit avec retry-after : cette durée', async () => {
    const { gateway, waits } = setup([
      new LlmError('rate_limit', 'r', { retryAfterMs: 4000 }),
      VALID,
    ]);
    await ask(gateway);
    expect(waits).toEqual([4000]);
  });

  it('retry-after au-delà de 10 s : 10 s', async () => {
    const { gateway, waits } = setup([
      new LlmError('rate_limit', 'r', { retryAfterMs: 60_000 }),
      VALID,
    ]);
    await ask(gateway);
    expect(waits).toEqual([10_000]);
  });

  it('pas d’attente après la dernière tentative ni sans nouvelle tentative', async () => {
    const { gateway, waits } = setup(['x', 'x']);
    await ask(gateway);
    expect(waits).toEqual([1000]);
    const second = setup([new LlmError('auth', 'a')]);
    await ask(second.gateway);
    expect(second.waits).toEqual([]);
  });
});

describe('createLlmGateway : coût', () => {
  it('jetons × prix du modèle (dollars par million) ; appel relevé', async () => {
    const { gateway } = setup([{ text: VALID, inputTokens: 1_000_000, outputTokens: 500_000 }]);
    const result = await ask(gateway);
    expect(result.calls).toEqual([
      {
        model: 'fake-model',
        inputTokens: 1_000_000,
        outputTokens: 500_000,
        costUsd: 2,
        durationMs: expect.any(Number) as number,
      },
    ]);
  });

  it('coût ajouté au budget, même pour une réponse invalide', async () => {
    const { gateway, budget } = setup([
      { text: 'x', inputTokens: 100_000, outputTokens: 0 },
      { text: VALID, inputTokens: 200_000, outputTokens: 0 },
    ]);
    const result = await ask(gateway);
    expect(result.calls.map((c) => c.costUsd)).toEqual([0.1, 0.2]);
    expect(budget.spentUsd).toBeCloseTo(0.3);
  });

  it('erreur du fournisseur : aucun appel facturé', async () => {
    const { gateway, budget } = setup([new LlmError('auth', 'a')]);
    expect((await ask(gateway)).calls).toEqual([]);
    expect(budget.spentUsd).toBe(0);
  });

  it('table connue : claude-opus-5-5 à 4 $ / 20 $', async () => {
    const { gateway } = setup([{ text: VALID, inputTokens: 1_000_000, outputTokens: 1_000_000 }], {
      model: 'claude-opus-5-5',
    });
    expect((await ask(gateway)).calls[0]?.costUsd).toBe(24);
  });

  it.each([
    ['claude-opus-5', 30],
    ['claude-opus-4-8', 30],
    ['claude-sonnet-5-5', 12],
    ['claude-sonnet-5', 12],
    ['claude-haiku-5-5', 0.6],
  ])('table connue : %s', async (model, cost) => {
    const { gateway } = setup([{ text: VALID, inputTokens: 1_000_000, outputTokens: 1_000_000 }], {
      model,
    });
    expect((await ask(gateway)).calls[0]?.costUsd).toBeCloseTo(cost);
  });

  it('repli : prix du modèle qui a répondu', async () => {
    const { gateway } = setup(
      [{ text: VALID, model: 'claude-opus-4-8', inputTokens: 1_000_000, outputTokens: 0 }],
      { model: 'claude-opus-5-5' },
    );
    expect((await ask(gateway)).calls[0]).toMatchObject({ model: 'claude-opus-4-8', costUsd: 5 });
  });

  it('modèle de réponse sans prix : prix du modèle demandé', async () => {
    const { gateway } = setup(
      [{ text: VALID, model: 'modele-inattendu', inputTokens: 1_000_000, outputTokens: 0 }],
      { model: 'claude-opus-5-5' },
    );
    expect((await ask(gateway)).calls[0]).toMatchObject({ model: 'modele-inattendu', costUsd: 4 });
  });

  it('pricing remplace la table connue', async () => {
    const { gateway } = setup([{ text: VALID, inputTokens: 1_000_000, outputTokens: 0 }], {
      model: 'claude-opus-5-5',
      pricing: { 'claude-opus-5-5': { inputPerMTok: 1, outputPerMTok: 1 } },
    });
    expect((await ask(gateway)).calls[0]?.costUsd).toBe(1);
  });

  it('modèle sans prix connu : refusé à la création', () => {
    const client = createFakeLlmClient({ model: 'mistral-small', responses: [] });
    expect(() => createLlmGateway(client, { budget: createLlmBudget(1) })).toThrow(
      UnknownModelPriceError,
    );
  });

  it('modèle local déclaré à 0 : accepté, coût nul', async () => {
    const { gateway } = setup([{ text: VALID, inputTokens: 5000, outputTokens: 5000 }], {
      model: 'llama3',
      pricing: { llama3: { inputPerMTok: 0, outputPerMTok: 0 } },
    });
    expect((await ask(gateway)).calls[0]?.costUsd).toBe(0);
  });
});

describe('createLlmGateway : plafond de coût', () => {
  it('budget épuisé : budget_exceeded sans appel', async () => {
    const budget = createLlmBudget(1);
    budget.add(1);
    const { gateway, client } = setup([VALID], { budget });
    const result = await ask(gateway);
    expect(result).toMatchObject({ ok: false, error: { kind: 'budget_exceeded' }, calls: [] });
    expect(client.requests).toHaveLength(0);
  });

  it('plafond atteint par la première tentative : pas de seconde', async () => {
    const budget = createLlmBudget(0.5);
    const { gateway, client } = setup(
      [{ text: 'x', inputTokens: 1_000_000, outputTokens: 0 }, VALID],
      { budget },
    );
    const result = await ask(gateway);
    expect(result).toMatchObject({ ok: false, error: { kind: 'budget_exceeded' } });
    expect(result.calls).toHaveLength(1);
    expect(client.requests).toHaveLength(1);
  });

  it('plafond atteint : aucune attente inutile avant d’abandonner', async () => {
    const budget = createLlmBudget(0.5);
    const { gateway, waits } = setup([{ text: 'x', inputTokens: 1_000_000, outputTokens: 0 }], {
      budget,
    });
    await ask(gateway);
    expect(waits).toEqual([]);
  });

  it('budget partagé par deux passerelles', async () => {
    const budget = createLlmBudget(1.5);
    const first = setup([{ text: VALID, inputTokens: 1_000_000, outputTokens: 0 }], { budget });
    const second = setup([{ text: VALID, inputTokens: 1_000_000, outputTokens: 0 }, VALID], {
      budget,
    });
    await ask(first.gateway);
    expect((await ask(second.gateway)).ok).toBe(true);
    expect((await ask(second.gateway)).ok).toBe(false);
    expect(budget.spentUsd).toBe(2);
  });
});
