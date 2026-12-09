import { describe, expect, it } from 'vitest';
import {
  closedPortUrl,
  useFakeHttpServer,
  type FakeResponse,
} from '../test-support/fake-http-server.ts';
import { createAnthropicClient, type AnthropicClientOptions } from './anthropic-client.ts';
import { LlmError, type LlmErrorKind } from './errors.ts';
import type { LlmCompletionRequest } from './types.ts';

const API_KEY = 'cle-de-test';
const JSON_SCHEMA = {
  type: 'object',
  properties: { items: { type: 'array' } },
  required: ['items'],
  additionalProperties: false,
};

function request(overrides: Partial<LlmCompletionRequest> = {}): LlmCompletionRequest {
  return {
    system: 'Consigne',
    user: 'Extraits',
    jsonSchema: JSON_SCHEMA,
    maxOutputTokens: 1000,
    signal: AbortSignal.timeout(5000),
    ...overrides,
  };
}

/** Réponse de l'API Messages. */
function message(overrides: Record<string, unknown> = {}): FakeResponse {
  return {
    body: {
      id: 'msg_test',
      type: 'message',
      role: 'assistant',
      model: 'claude-opus-5-5',
      content: [{ type: 'text', text: '{"items":[]}' }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 120, output_tokens: 30 },
      ...overrides,
    },
  };
}

function apiError(
  status: number,
  type: string,
  headers: Record<string, string> = {},
): FakeResponse {
  return {
    status,
    headers,
    body: { type: 'error', error: { type, message: `Message du fournisseur (${type})` } },
  };
}

async function setup(responses: FakeResponse[], options: Partial<AnthropicClientOptions> = {}) {
  const server = await useFakeHttpServer(responses);
  const client = createAnthropicClient({ apiKey: API_KEY, baseUrl: server.url, ...options });
  return { server, client };
}

/** Erreur levée par la promesse : toujours une `LlmError`. */
async function errorOf(promise: Promise<unknown>): Promise<LlmError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(LlmError);
    return error as LlmError;
  }
  throw new Error('La promesse aurait dû échouer.');
}

describe('createAnthropicClient : requête', () => {
  it('fournisseur et modèle par défaut', async () => {
    const { client } = await setup([]);
    expect([client.provider, client.model]).toEqual(['anthropic', 'claude-opus-5-5']);
  });

  it('API Messages, clé en Bearer (SDK 1.x), repli serveur annoncé', async () => {
    const { client, server } = await setup([message()]);
    await client.complete(request());
    const [sent] = server.requests;
    expect(sent?.method).toBe('POST');
    expect(sent?.url).toMatch(/^\/v1\/messages(\?|$)/);
    expect(sent?.headers.authorization).toBe(`Bearer ${API_KEY}`);
    expect(sent?.headers['anthropic-beta']).toContain('server-side-fallback-2026-07-01');
  });

  it('corps : modèle, consigne, message, max_tokens, sortie structurée, effort low, repli', async () => {
    const { client, server } = await setup([message()]);
    await client.complete(request());
    const body = server.requests[0]?.body;
    expect(body).toMatchObject({
      model: 'claude-opus-5-5',
      system: 'Consigne',
      messages: [{ role: 'user', content: 'Extraits' }],
      max_tokens: 1000,
      output_config: { effort: 'low', format: { type: 'json_schema', schema: JSON_SCHEMA } },
      fallbacks: 'default',
    });
    expect(body).not.toHaveProperty('thinking');
  });

  it('modèle et effort configurables', async () => {
    const { client, server } = await setup([message()], {
      model: 'claude-sonnet-5-5',
      effort: 'medium',
    });
    expect(client.model).toBe('claude-sonnet-5-5');
    await client.complete(request());
    expect(server.requests[0]?.body).toMatchObject({
      model: 'claude-sonnet-5-5',
      output_config: { effort: 'medium' },
    });
  });
});

describe('createAnthropicClient : identité (clé du cache)', () => {
  it('fournisseur, modèle et effort ; ni clé ni adresse', () => {
    expect(createAnthropicClient({ apiKey: API_KEY }).identity).toBe(
      'anthropic|claude-opus-5-5|effort=low',
    );
    const other = createAnthropicClient({
      apiKey: 'autre-cle',
      baseUrl: 'http://127.0.0.1:1',
      model: 'claude-sonnet-5-5',
      effort: 'high',
    });
    expect(other.identity).toBe('anthropic|claude-sonnet-5-5|effort=high');
  });
});

describe('createAnthropicClient : réponse', () => {
  it('texte, modèle qui a répondu, jetons', async () => {
    const { client } = await setup([message()]);
    expect(await client.complete(request())).toEqual({
      text: '{"items":[]}',
      model: 'claude-opus-5-5',
      usage: { inputTokens: 120, outputTokens: 30 },
    });
  });

  it('blocs text concaténés, autres blocs ignorés', async () => {
    const { client } = await setup([
      message({
        content: [
          { type: 'thinking', thinking: 'réflexion', signature: 'sig' },
          { type: 'text', text: '{"items":' },
          { type: 'text', text: '[]}' },
        ],
      }),
    ]);
    expect((await client.complete(request())).text).toBe('{"items":[]}');
  });

  it('repli : modèle de la réponse', async () => {
    const { client } = await setup([message({ model: 'claude-opus-4-8' })]);
    expect((await client.complete(request())).model).toBe('claude-opus-4-8');
  });

  it.each<[string, LlmErrorKind]>([
    ['refusal', 'refusal'],
    ['max_tokens', 'truncated'],
  ])('stop_reason %s : %s', async (stopReason, kind) => {
    const { client } = await setup([message({ stop_reason: stopReason })]);
    expect((await errorOf(client.complete(request()))).kind).toBe(kind);
  });

  it('réponse illisible (sans contenu) : server', async () => {
    const { client } = await setup([{ body: { inattendu: true } }]);
    expect((await errorOf(client.complete(request()))).kind).toBe('server');
  });
});

describe('createAnthropicClient : erreurs', () => {
  it.each<[number, string, LlmErrorKind]>([
    [401, 'authentication_error', 'auth'],
    [403, 'permission_error', 'auth'],
    [400, 'invalid_request_error', 'bad_request'],
    [429, 'rate_limit_error', 'rate_limit'],
    [500, 'api_error', 'server'],
    [529, 'overloaded_error', 'server'],
  ])('statut %i : %s', async (status, type, kind) => {
    const { client, server } = await setup([apiError(status, type), message()]);
    const error = await errorOf(client.complete(request()));
    expect(error.kind).toBe(kind);
    expect(error.message).toContain(`Message du fournisseur (${type})`);
    expect(error.message).not.toContain(API_KEY);
    expect(server.requests).toHaveLength(1);
  });

  it('429 avec retry-after : durée relevée en ms', async () => {
    const { client } = await setup([apiError(429, 'rate_limit_error', { 'retry-after': '3' })]);
    const error = await errorOf(client.complete(request()));
    expect(error.retryAfterMs).toBe(3000);
  });

  it('503 avec retry-after : durée relevée aussi', async () => {
    const { client } = await setup([apiError(503, 'api_error', { 'retry-after': '5' })]);
    const error = await errorOf(client.complete(request()));
    expect([error.kind, error.retryAfterMs]).toEqual(['server', 5000]);
  });

  it('429 sans retry-after : aucune durée', async () => {
    const { client } = await setup([apiError(429, 'rate_limit_error')]);
    expect((await errorOf(client.complete(request()))).retryAfterMs).toBeUndefined();
  });

  it('signal échu pendant l’appel : timeout', async () => {
    const { client } = await setup([{ ...message(), delayMs: 2000 }]);
    const error = await errorOf(client.complete(request({ signal: AbortSignal.timeout(50) })));
    expect(error.kind).toBe('timeout');
  });

  it('connexion refusée : network', async () => {
    const client = createAnthropicClient({ apiKey: API_KEY, baseUrl: await closedPortUrl() });
    expect((await errorOf(client.complete(request()))).kind).toBe('network');
  });
});
