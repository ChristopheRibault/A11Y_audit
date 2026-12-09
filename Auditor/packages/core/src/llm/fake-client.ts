import { timeoutError } from './errors.ts';
import type { LlmError } from './errors.ts';
import type { LlmClient, LlmCompletion, LlmCompletionRequest } from './types.ts';

/** Réponse scriptée : texte seul (0 jeton, modèle du client), texte détaillé ou erreur. */
export type FakeLlmResponse =
  string | LlmError | { text: string; model?: string; inputTokens?: number; outputTokens?: number };

export interface FakeLlmClientOptions {
  /** Défaut `fake-model`. */
  model?: string;
  /** Défaut `fake|<modèle>`. */
  identity?: string;
  responses: FakeLlmResponse[];
  /** Retard de chaque réponse ; le signal l'interrompt (délai dépassé). */
  delayMs?: number;
}

export interface FakeLlmClient extends LlmClient {
  /** Demandes reçues, dans l'ordre. */
  readonly requests: LlmCompletionRequest[];
}

/** Client sans réseau pour les tests : chaque appel consomme la réponse suivante. */
export function createFakeLlmClient(options: FakeLlmClientOptions): FakeLlmClient {
  const model = options.model ?? 'fake-model';
  const pending = [...options.responses];
  const requests: LlmCompletionRequest[] = [];
  return {
    provider: 'fake',
    model,
    identity: options.identity ?? `fake|${model}`,
    requests,
    async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
      requests.push(request);
      const response = pending.shift();
      if (options.delayMs) await wait(options.delayMs, request.signal);
      if (response === undefined) {
        throw new Error(`Client factice : plus de réponse pour l'appel n° ${requests.length}.`);
      }
      if (response instanceof Error) throw response;
      const detailed = typeof response === 'string' ? { text: response } : response;
      return {
        text: detailed.text,
        model: detailed.model ?? model,
        usage: {
          inputTokens: detailed.inputTokens ?? 0,
          outputTokens: detailed.outputTokens ?? 0,
        },
      };
    },
  };
}

function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(timeoutError('Client factice'));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
  });
}
