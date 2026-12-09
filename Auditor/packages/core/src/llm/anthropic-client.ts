import Anthropic, { APIError, APIUserAbortError } from '@anthropic-ai/sdk';
import { z } from 'zod';
import { LlmError, httpError, messageOf, timeoutError } from './errors.ts';
import type { LlmClient, LlmCompletion, LlmCompletionRequest } from './types.ts';

export const DEFAULT_ANTHROPIC_MODEL = 'claude-opus-5-5';
export const ANTHROPIC_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export type AnthropicEffort = (typeof ANTHROPIC_EFFORTS)[number];

/** Repli serveur : un refus est relancé sur un autre modèle dans le même appel. */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const PROVIDER = 'Anthropic';

export interface AnthropicClientOptions {
  /** Défaut `claude-opus-5-5`. */
  model?: string;
  /** Absente : lue dans l'environnement par le SDK. */
  apiKey?: string;
  baseUrl?: string;
  /** Défaut `low`. */
  effort?: AnthropicEffort;
}

/** Réponse attendue de l'API Messages (le reste est ignoré). */
const MessageShape = z.object({
  model: z.string(),
  content: z.array(z.object({ type: z.string(), text: z.string().optional() })),
  stop_reason: z.string().nullable(),
  usage: z.object({ input_tokens: z.number(), output_tokens: z.number() }),
});

export function createAnthropicClient(options: AnthropicClientOptions = {}): LlmClient {
  const model = options.model ?? DEFAULT_ANTHROPIC_MODEL;
  const effort = options.effort ?? 'low';
  // Aucune nouvelle tentative du SDK : celles de la passerelle gardent coût et appels exacts.
  const sdk = new Anthropic({ apiKey: options.apiKey, baseURL: options.baseUrl, maxRetries: 0 });
  return {
    provider: 'anthropic',
    model,
    identity: `anthropic|${model}|effort=${effort}`,
    async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
      let response: unknown;
      try {
        response = await sdk.beta.messages.create(
          {
            model,
            max_tokens: request.maxOutputTokens,
            system: request.system,
            messages: [{ role: 'user', content: request.user }],
            output_config: {
              effort,
              format: { type: 'json_schema', schema: request.jsonSchema },
            },
            fallbacks: 'default',
            betas: [FALLBACK_BETA],
          },
          { signal: request.signal },
        );
      } catch (error) {
        throw toLlmError(error);
      }
      return readMessage(response);
    },
  };
}

function readMessage(response: unknown): LlmCompletion {
  const parsed = MessageShape.safeParse(response);
  if (!parsed.success) throw new LlmError('server', `${PROVIDER} : réponse illisible.`);
  const message = parsed.data;
  if (message.stop_reason === 'refusal') {
    throw new LlmError('refusal', `${PROVIDER} : le modèle a refusé de répondre.`);
  }
  if (message.stop_reason === 'max_tokens') {
    throw new LlmError('truncated', `${PROVIDER} : réponse coupée (max_tokens atteint).`);
  }
  return {
    text: message.content
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join(''),
    model: message.model,
    usage: {
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
    },
  };
}

/** Garde typée : `instanceof` seul donne une `APIError<any>`. */
function isApiError(error: unknown): error is APIError {
  return error instanceof APIError;
}

function toLlmError(error: unknown): LlmError {
  if (error instanceof APIUserAbortError) {
    return timeoutError(PROVIDER);
  }
  if (isApiError(error) && error.status !== undefined) {
    return httpError(
      PROVIDER,
      error.status,
      error.apiMessage ?? undefined,
      error.headers?.get('retry-after'),
    );
  }
  // Connexion impossible (`APIConnectionError`) ou autre échec du SDK.
  return new LlmError('network', `${PROVIDER} : ${messageOf(error)}`);
}
