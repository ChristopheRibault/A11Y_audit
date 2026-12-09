import { z } from 'zod';
import { LlmError, httpError, messageOf, timeoutError } from './errors.ts';
import type { LlmClient, LlmCompletion, LlmCompletionRequest } from './types.ts';

const PROVIDER = 'Fournisseur compatible OpenAI';

export interface OpenAiCompatibleClientOptions {
  /** Adresse de l'API, `/chat/completions` y est ajouté (ex. `https://api.mistral.ai/v1`). */
  baseUrl: string;
  model: string;
  /** Absente (Ollama) : aucun en-tête `Authorization`. */
  apiKey?: string;
}

/** Réponse attendue de `/chat/completions` (le reste est ignoré). */
const CompletionShape = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable() }),
        finish_reason: z.string().nullable().optional(),
      }),
    )
    .min(1),
  usage: z
    .object({ prompt_tokens: z.number(), completion_tokens: z.number() })
    .partial()
    .optional(),
});

const ErrorShape = z.object({ error: z.object({ message: z.string() }) });

/**
 * Client `fetch` pour les API compatibles OpenAI (Mistral, Groq, Gemini, Ollama…).
 * Pas de sortie structurée imposée : la passerelle valide le JSON.
 */
export function createOpenAiCompatibleClient(options: OpenAiCompatibleClientOptions): LlmClient {
  const base = options.baseUrl.endsWith('/') ? options.baseUrl.slice(0, -1) : options.baseUrl;
  const endpoint = `${base}/chat/completions`;
  const headers = {
    'content-type': 'application/json',
    ...(options.apiKey === undefined ? {} : { authorization: `Bearer ${options.apiKey}` }),
  };
  return {
    provider: 'openai-compatible',
    model: options.model,
    identity: `openai-compatible|${base}|${options.model}`,
    async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
      const body = JSON.stringify({
        model: options.model,
        messages: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
        max_tokens: request.maxOutputTokens,
      });
      let response: Response;
      let text: string;
      try {
        response = await fetch(endpoint, {
          method: 'POST',
          headers,
          body,
          signal: request.signal,
        });
        text = await response.text();
      } catch (error) {
        if (request.signal.aborted) throw timeoutError(PROVIDER);
        throw new LlmError('network', `${PROVIDER} : connexion impossible (${messageOf(error)}).`);
      }
      if (!response.ok) {
        throw httpError(
          PROVIDER,
          response.status,
          errorDetail(text),
          response.headers.get('retry-after'),
        );
      }
      return readCompletion(text, options.model);
    },
  };
}

function readCompletion(text: string, model: string): LlmCompletion {
  const parsed = CompletionShape.safeParse(parseJson(text));
  if (!parsed.success) throw new LlmError('server', `${PROVIDER} : réponse illisible.`);
  const { choices, usage } = parsed.data;
  const [choice] = choices;
  if (choice?.finish_reason === 'length') {
    throw new LlmError('truncated', `${PROVIDER} : réponse coupée (max_tokens atteint).`);
  }
  if (choice?.finish_reason === 'content_filter') {
    throw new LlmError('refusal', `${PROVIDER} : réponse bloquée par le filtre de contenu.`);
  }
  return {
    text: choice?.message.content ?? '',
    model: parsed.data.model ?? model,
    // Jetons absents : 0 (le coût est alors sous-estimé).
    usage: { inputTokens: usage?.prompt_tokens ?? 0, outputTokens: usage?.completion_tokens ?? 0 },
  };
}

function errorDetail(text: string): string | undefined {
  const parsed = ErrorShape.safeParse(parseJson(text));
  return parsed.success ? parsed.data.error.message : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
