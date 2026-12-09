import { describe, expect, it } from 'vitest';
import {
  closedPortUrl,
  useFakeHttpServer,
  type FakeResponse,
} from '../test-support/fake-http-server.ts';
import { LlmError, type LlmErrorKind } from './errors.ts';
import {
  createOpenAiCompatibleClient,
  type OpenAiCompatibleClientOptions,
} from './openai-compatible-client.ts';
import type { LlmCompletionRequest } from './types.ts';

const API_KEY = 'cle-de-test';

function request(overrides: Partial<LlmCompletionRequest> = {}): LlmCompletionRequest {
  return {
    system: 'Consigne',
    user: 'Extraits',
    jsonSchema: { type: 'object' },
    maxOutputTokens: 1000,
    signal: AbortSignal.timeout(5000),
    ...overrides,
  };
}

/** Réponse de `/chat/completions`. */
function completion(
  overrides: { content?: string; finishReason?: string; extra?: Record<string, unknown> } = {},
): FakeResponse {
  return {
    body: {
      id: 'chatcmpl-test',
      object: 'chat.completion',
      model: 'mistral-small-latest',
      choices: [
        {
          index: 0,
          message: { role: 'assistant', content: overrides.content ?? '{"items":[]}' },
          finish_reason: overrides.finishReason ?? 'stop',
        },
      ],
      usage: { prompt_tokens: 80, completion_tokens: 20, total_tokens: 100 },
      ...overrides.extra,
    },
  };
}

async function setup(
  responses: FakeResponse[],
  options: Partial<OpenAiCompatibleClientOptions> = {},
) {
  const server = await useFakeHttpServer(responses);
  const client = createOpenAiCompatibleClient({
    baseUrl: `${server.url}/v1`,
    model: 'mistral-small-latest',
    apiKey: API_KEY,
    ...options,
  });
  return { server, client };
}

async function errorOf(promise: Promise<unknown>): Promise<LlmError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(LlmError);
    return error as LlmError;
  }
  throw new Error('La promesse aurait dû échouer.');
}

describe('createOpenAiCompatibleClient : requête', () => {
  it('fournisseur et modèle', async () => {
    const { client } = await setup([]);
    expect([client.provider, client.model]).toEqual(['openai-compatible', 'mistral-small-latest']);
  });

  it('POST {baseUrl}/chat/completions, clé en Bearer', async () => {
    const { client, server } = await setup([completion()]);
    await client.complete(request());
    const [sent] = server.requests;
    expect(sent?.method).toBe('POST');
    expect(sent?.url).toBe('/v1/chat/completions');
    expect(sent?.headers.authorization).toBe(`Bearer ${API_KEY}`);
    expect(sent?.headers['content-type']).toContain('application/json');
  });

  it('baseUrl terminée par / : pas de double barre', async () => {
    const server = await useFakeHttpServer([completion()]);
    const client = createOpenAiCompatibleClient({ baseUrl: `${server.url}/v1/`, model: 'm' });
    await client.complete(request());
    expect(server.requests[0]?.url).toBe('/v1/chat/completions');
  });

  it('sans clé (Ollama) : aucun en-tête Authorization', async () => {
    const { client, server } = await setup([completion()], { apiKey: undefined });
    await client.complete(request());
    expect(server.requests[0]?.headers).not.toHaveProperty('authorization');
  });

  it('corps : modèle, messages system puis user, max_tokens ; sortie structurée non imposée', async () => {
    const { client, server } = await setup([completion()]);
    await client.complete(request());
    const body = server.requests[0]?.body;
    expect(body).toEqual({
      model: 'mistral-small-latest',
      messages: [
        { role: 'system', content: 'Consigne' },
        { role: 'user', content: 'Extraits' },
      ],
      max_tokens: 1000,
    });
  });
});

describe('createOpenAiCompatibleClient : identité (clé du cache)', () => {
  it('fournisseur, adresse sans barre finale et modèle ; jamais la clé', () => {
    const options = { baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3' };
    const expected = 'openai-compatible|http://127.0.0.1:11434/v1|llama3';
    expect(createOpenAiCompatibleClient(options).identity).toBe(expected);
    expect(
      createOpenAiCompatibleClient({ ...options, baseUrl: `${options.baseUrl}/`, apiKey: API_KEY })
        .identity,
    ).toBe(expected);
  });
});

describe('createOpenAiCompatibleClient : réponse', () => {
  it('texte, modèle de la réponse, jetons', async () => {
    const { client } = await setup([completion()]);
    expect(await client.complete(request())).toEqual({
      text: '{"items":[]}',
      model: 'mistral-small-latest',
      usage: { inputTokens: 80, outputTokens: 20 },
    });
  });

  it('modèle précis de la réponse (alias résolu) : celui-ci', async () => {
    const { client } = await setup([completion({ extra: { model: 'mistral-small-2509' } })]);
    expect((await client.complete(request())).model).toBe('mistral-small-2509');
  });

  it('modèle absent de la réponse : modèle du client', async () => {
    const { client } = await setup([completion({ extra: { model: undefined } })], {
      model: 'llama3',
    });
    expect((await client.complete(request())).model).toBe('llama3');
  });

  it('jetons absents : 0', async () => {
    const { client } = await setup([completion({ extra: { usage: undefined } })]);
    expect((await client.complete(request())).usage).toEqual({ inputTokens: 0, outputTokens: 0 });
  });

  it.each<[string, LlmErrorKind]>([
    ['length', 'truncated'],
    ['content_filter', 'refusal'],
  ])('finish_reason %s : %s', async (finishReason, kind) => {
    const { client } = await setup([completion({ finishReason })]);
    expect((await errorOf(client.complete(request()))).kind).toBe(kind);
  });

  it('réponse illisible (sans choices) : server', async () => {
    const { client } = await setup([{ body: { inattendu: true } }]);
    expect((await errorOf(client.complete(request()))).kind).toBe('server');
  });

  it('corps non JSON : server', async () => {
    const { client } = await setup([{ body: undefined }]);
    expect((await errorOf(client.complete(request()))).kind).toBe('server');
  });
});

describe('createOpenAiCompatibleClient : erreurs', () => {
  it.each<[number, LlmErrorKind]>([
    [401, 'auth'],
    [403, 'auth'],
    [400, 'bad_request'],
    [404, 'bad_request'],
    [422, 'bad_request'],
    [429, 'rate_limit'],
    [500, 'server'],
    [503, 'server'],
  ])('statut %i : %s', async (status, kind) => {
    const { client, server } = await setup([
      { status, body: { error: { message: `Message du fournisseur (${status})` } } },
    ]);
    const error = await errorOf(client.complete(request()));
    expect(error.kind).toBe(kind);
    expect(error.message).toContain(`Message du fournisseur (${status})`);
    expect(error.message).not.toContain(API_KEY);
    expect(server.requests).toHaveLength(1);
  });

  it('429 avec retry-after : durée relevée en ms', async () => {
    const { client } = await setup([{ status: 429, headers: { 'retry-after': '2' }, body: {} }]);
    expect((await errorOf(client.complete(request()))).retryAfterMs).toBe(2000);
  });

  it('signal échu pendant l’appel : timeout', async () => {
    const { client } = await setup([{ ...completion(), delayMs: 2000 }]);
    const error = await errorOf(client.complete(request({ signal: AbortSignal.timeout(50) })));
    expect(error.kind).toBe('timeout');
  });

  it('connexion refusée : network', async () => {
    const client = createOpenAiCompatibleClient({ baseUrl: await closedPortUrl(), model: 'm' });
    expect((await errorOf(client.complete(request()))).kind).toBe('network');
  });
});
