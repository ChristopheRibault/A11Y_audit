import { describe, expect, it } from 'vitest';
import { useFakeHttpServer } from '../test-support/fake-http-server.ts';
import { createLlmClient } from './config.ts';
import { LlmConfigError } from './errors.ts';

describe('createLlmClient', () => {
  it('anthropic : modèle par défaut claude-opus-5-5', () => {
    const client = createLlmClient({ provider: 'anthropic', apiKey: 'k' });
    expect([client.provider, client.model]).toEqual(['anthropic', 'claude-opus-5-5']);
  });

  it('anthropic : modèle, adresse et effort transmis', async () => {
    const server = await useFakeHttpServer([
      {
        body: {
          id: 'msg',
          type: 'message',
          role: 'assistant',
          model: 'claude-sonnet-5-5',
          content: [{ type: 'text', text: '{}' }],
          stop_reason: 'end_turn',
          stop_sequence: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      },
    ]);
    const client = createLlmClient({
      provider: 'anthropic',
      apiKey: 'k',
      baseUrl: server.url,
      model: 'claude-sonnet-5-5',
      effort: 'high',
    });
    await client.complete({
      system: 's',
      user: 'u',
      jsonSchema: {},
      maxOutputTokens: 10,
      signal: AbortSignal.timeout(5000),
    });
    expect(server.requests[0]?.body).toMatchObject({
      model: 'claude-sonnet-5-5',
      output_config: { effort: 'high' },
    });
  });

  it('openai-compatible : adresse et modèle', () => {
    const client = createLlmClient({
      provider: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:11434/v1',
      model: 'llama3',
    });
    expect([client.provider, client.model]).toEqual(['openai-compatible', 'llama3']);
  });

  it.each([
    ['fournisseur inconnu', { provider: 'gpt' }],
    ['openai-compatible sans adresse', { provider: 'openai-compatible', model: 'm' }],
    ['openai-compatible sans modèle', { provider: 'openai-compatible', baseUrl: 'http://x/v1' }],
    ['adresse invalide', { provider: 'openai-compatible', baseUrl: 'pas une url', model: 'm' }],
    ['adresse hors http(s)', { provider: 'anthropic', baseUrl: 'file:///etc' }],
    ['effort inconnu', { provider: 'anthropic', effort: 'extreme' }],
    ['modèle vide', { provider: 'anthropic', model: '' }],
    ['clé vide', { provider: 'anthropic', apiKey: '' }],
    ['champ inconnu', { provider: 'anthropic', temperature: 0 }],
    ['pas un objet', 'anthropic'],
  ])('%s : LlmConfigError', (_case, config) => {
    expect(() => createLlmClient(config as never)).toThrow(LlmConfigError);
  });

  it('message d’erreur : champ fautif cité, jamais la clé', () => {
    try {
      createLlmClient({ provider: 'anthropic', apiKey: 'secret-123', effort: 'extreme' } as never);
      expect.unreachable();
    } catch (error) {
      expect((error as Error).message).toContain('effort');
      expect((error as Error).message).not.toContain('secret-123');
    }
  });
});
