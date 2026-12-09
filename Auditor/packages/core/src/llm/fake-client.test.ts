import { describe, expect, it } from 'vitest';
import { LlmError } from './errors.ts';
import { createFakeLlmClient } from './fake-client.ts';
import type { LlmCompletionRequest } from './types.ts';

function request(partial: Partial<LlmCompletionRequest> = {}): LlmCompletionRequest {
  return {
    system: 'Consigne',
    user: 'Extraits',
    jsonSchema: { type: 'object' },
    maxOutputTokens: 100,
    signal: new AbortController().signal,
    ...partial,
  };
}

describe('createFakeLlmClient', () => {
  it('fournisseur fake, modèle par défaut fake-model', () => {
    const client = createFakeLlmClient({ responses: [] });
    expect([client.provider, client.model]).toEqual(['fake', 'fake-model']);
  });

  it('identité : fake|<modèle>, remplaçable', () => {
    expect(createFakeLlmClient({ responses: [] }).identity).toBe('fake|fake-model');
    expect(createFakeLlmClient({ model: 'm', responses: [] }).identity).toBe('fake|m');
    expect(createFakeLlmClient({ responses: [], identity: 'autre' }).identity).toBe('autre');
  });

  it('réponses rendues dans l’ordre ; texte seul : modèle du client, jetons à 0', async () => {
    const client = createFakeLlmClient({
      model: 'claude-opus-5-5',
      responses: [
        '{"a":1}',
        { text: '{"a":2}', model: 'claude-opus-4-8', inputTokens: 10, outputTokens: 3 },
      ],
    });
    expect(await client.complete(request())).toEqual({
      text: '{"a":1}',
      model: 'claude-opus-5-5',
      usage: { inputTokens: 0, outputTokens: 0 },
    });
    expect(await client.complete(request())).toEqual({
      text: '{"a":2}',
      model: 'claude-opus-4-8',
      usage: { inputTokens: 10, outputTokens: 3 },
    });
  });

  it('erreur scriptée : levée telle quelle', async () => {
    const error = new LlmError('rate_limit', 'Trop de requêtes', { retryAfterMs: 2000 });
    const client = createFakeLlmClient({ responses: [error] });
    await expect(client.complete(request())).rejects.toBe(error);
  });

  it('liste épuisée : erreur explicite (le test a oublié une réponse)', async () => {
    const client = createFakeLlmClient({ responses: ['{}'] });
    await client.complete(request());
    await expect(client.complete(request())).rejects.toThrow(/plus de réponse/);
  });

  it('demandes enregistrées (ce qui part vers le fournisseur)', async () => {
    const client = createFakeLlmClient({ responses: ['{}', '{}'] });
    await client.complete(request({ user: 'Un' }));
    await client.complete(request({ user: 'Deux' }));
    expect(client.requests.map((r) => r.user)).toEqual(['Un', 'Deux']);
  });

  it('délai : réponse après delayMs', async () => {
    const client = createFakeLlmClient({ responses: ['{}'], delayMs: 100 });
    const start = Date.now();
    await client.complete(request());
    expect(Date.now() - start).toBeGreaterThanOrEqual(90);
  });

  it('signal déjà échu : LlmError timeout sans attendre', async () => {
    const client = createFakeLlmClient({ responses: ['{}'], delayMs: 5000 });
    const signal = AbortSignal.abort();
    await expect(client.complete(request({ signal }))).rejects.toMatchObject({ kind: 'timeout' });
  });

  it('délai interrompu par le signal : LlmError timeout', async () => {
    const client = createFakeLlmClient({ responses: ['{}'], delayMs: 1000 });
    const promise = client.complete(request({ signal: AbortSignal.timeout(20) }));
    await expect(promise).rejects.toMatchObject({ name: 'LlmError', kind: 'timeout' });
  });
});
