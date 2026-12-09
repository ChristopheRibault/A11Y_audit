import { z } from 'zod';
import type { LlmBudget } from './budget.ts';
import { llmCacheKey } from './cache-key.ts';
import type { LlmCache, LlmCacheEntry } from './cache.ts';
import {
  LlmError,
  RETRYABLE_LLM_ERRORS,
  UnknownModelPriceError,
  messageOf,
  type LlmErrorKind,
} from './errors.ts';
import { KNOWN_MODEL_PRICES, costOf, type ModelPrice } from './pricing.ts';
import type { LlmClient, LlmCompletion } from './types.ts';

export interface LlmGatewayOptions {
  budget: LlmBudget;
  /** Prix par modèle, en dollars par million de jetons (complète ou remplace la table connue). */
  pricing?: Record<string, ModelPrice>;
  /** Appels au plus pour une demande (défaut 2). */
  maxAttempts?: number;
  /** Délai de chaque tentative (défaut 30 000 ms). */
  timeoutMs?: number;
  /** Défaut 4 000. */
  maxOutputTokens?: number;
  /** Attente entre deux tentatives (remplaçable dans les tests). */
  sleep?: (ms: number) => Promise<void>;
  /** Réponses valides déjà obtenues ; absent : aucun cache. */
  cache?: LlmCache;
}

/** Appel facturé. */
export interface LlmCall {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
}

export type LlmFailureKind = LlmErrorKind | 'invalid_response' | 'budget_exceeded';

export interface LlmFailure {
  kind: LlmFailureKind;
  message: string;
}

/** Issue des appels au fournisseur, avant le cache. */
type ProviderResult<T> =
  { ok: true; value: T; calls: LlmCall[] } | { ok: false; error: LlmFailure; calls: LlmCall[] };

/** `cached` : valeur lue dans le cache ; `warnings` : pannes du cache, jamais bloquantes. */
export type LlmResult<T> = ProviderResult<T> & { cached: boolean; warnings: string[] };

export interface LlmAskRequest<T> {
  system: string;
  user: string;
  schema: z.ZodType<T>;
}

/** Seul point d'accès aux modèles : réponse validée ou erreur typée, jamais d'exception. */
export interface LlmGateway {
  model: string;
  provider: LlmClient['provider'];
  ask<T>(request: LlmAskRequest<T>): Promise<LlmResult<T>>;
}

const RETRY_WAIT_MS = 1000;
const MAX_RETRY_AFTER_MS = 10_000;
const QUOTED_RESPONSE_LENGTH = 200;

/** Issue d'une tentative ; `call` présent quand le fournisseur a répondu (appel facturé). */
type Attempt<T> =
  | { ok: true; value: T; call: LlmCall }
  | { ok: false; error: LlmFailure; retryable: boolean; waitMs: number; call?: LlmCall };

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export function createLlmGateway(client: LlmClient, options: LlmGatewayOptions): LlmGateway {
  const {
    budget,
    maxAttempts = 2,
    timeoutMs = 30_000,
    maxOutputTokens = 4000,
    sleep = defaultSleep,
    cache,
  } = options;
  const prices: Record<string, ModelPrice> = { ...KNOWN_MODEL_PRICES, ...options.pricing };
  const requestedPrice = prices[client.model];
  if (requestedPrice === undefined) throw new UnknownModelPriceError(client.model);

  const callOf = (completion: LlmCompletion, durationMs: number): LlmCall => {
    const { inputTokens, outputTokens } = completion.usage;
    const price = prices[completion.model] ?? requestedPrice;
    return {
      model: completion.model,
      inputTokens,
      outputTokens,
      costUsd: costOf(price, inputTokens, outputTokens),
      durationMs,
    };
  };

  const attempt = async <T>(request: LlmAskRequest<T>, jsonSchema: Record<string, unknown>) => {
    const started = performance.now();
    let completion: LlmCompletion;
    try {
      completion = await client.complete({
        system: request.system,
        user: request.user,
        jsonSchema,
        maxOutputTokens,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      return clientFailure<T>(error);
    }
    const call = callOf(completion, Math.round(performance.now() - started));
    const parsed = parseResponse(completion.text, request.schema);
    return parsed.ok
      ? { ok: true as const, value: parsed.value, call }
      : { ...invalidResponse<T>(parsed.message), call };
  };

  const askProvider = async <T>(
    request: LlmAskRequest<T>,
    jsonSchema: Record<string, unknown>,
  ): Promise<ProviderResult<T>> => {
    const calls: LlmCall[] = [];
    // Chaque tentative dépend de l'issue de la précédente : appels en série.
    for (let n = 1; ; n++) {
      if (budget.exhausted) return { ok: false, error: budgetExceeded(budget), calls };
      const outcome: Attempt<T> = await attempt(request, jsonSchema); // NOSONAR
      if (outcome.call) {
        calls.push(outcome.call);
        budget.add(outcome.call.costUsd);
      }
      if (outcome.ok) return { ok: true, value: outcome.value, calls };
      if (!outcome.retryable || n >= maxAttempts) return { ok: false, error: outcome.error, calls };
      if (!budget.exhausted) await sleep(outcome.waitMs); // NOSONAR
    }
  };

  return {
    model: client.model,
    provider: client.provider,
    async ask<T>(request: LlmAskRequest<T>): Promise<LlmResult<T>> {
      const jsonSchema = z.toJSONSchema(request.schema) as Record<string, unknown>;
      const warnings: string[] = [];
      if (cache === undefined) {
        return { ...(await askProvider(request, jsonSchema)), cached: false, warnings };
      }
      const key = llmCacheKey({
        client: client.identity,
        system: request.system,
        user: request.user,
        jsonSchema,
        maxOutputTokens,
      });
      const hit = await readCache(cache, key, request.schema, warnings);
      if (hit) return { ok: true, value: hit.value, calls: [], cached: true, warnings };
      const result = await askProvider(request, jsonSchema);
      const lastCall = result.calls.at(-1);
      if (result.ok && lastCall) {
        const entry = {
          value: result.value,
          model: lastCall.model,
          createdAt: new Date().toISOString(),
        };
        await writeCache(cache, key, entry, warnings);
      }
      return { ...result, cached: false, warnings };
    },
  };
}

/** Valeur en cache revalidée par le schéma ; panne ou entrée refusée : absence, avec avertissement. */
async function readCache<T>(
  cache: LlmCache,
  key: string,
  schema: z.ZodType<T>,
  warnings: string[],
): Promise<{ value: T } | undefined> {
  let entry: LlmCacheEntry | undefined;
  try {
    entry = await cache.get(key);
  } catch (error) {
    warnings.push(`Cache LLM illisible : ${messageOf(error)}`);
    return undefined;
  }
  if (entry === undefined) return undefined;
  const parsed = schema.safeParse(entry.value);
  if (parsed.success) return { value: parsed.data };
  warnings.push('Cache LLM : entrée refusée par le schéma, demande renvoyée au fournisseur.');
  return undefined;
}

async function writeCache(
  cache: LlmCache,
  key: string,
  entry: LlmCacheEntry,
  warnings: string[],
): Promise<void> {
  try {
    await cache.set(key, entry);
  } catch (error) {
    warnings.push(`Cache LLM non écrit : ${messageOf(error)}`);
  }
}

/** Erreur du client : `LlmError` reprise, toute autre exception vue comme une panne réseau. */
function clientFailure<T>(error: unknown): Attempt<T> {
  const llmError =
    error instanceof LlmError
      ? error
      : new LlmError('network', `Erreur imprévue du client : ${messageOf(error)}`);
  const waitMs =
    llmError.retryAfterMs === undefined
      ? RETRY_WAIT_MS
      : Math.min(llmError.retryAfterMs, MAX_RETRY_AFTER_MS);
  return {
    ok: false,
    error: { kind: llmError.kind, message: llmError.message },
    retryable: RETRYABLE_LLM_ERRORS.has(llmError.kind),
    waitMs,
  };
}

function invalidResponse<T>(message: string): Attempt<T> & { ok: false } {
  return {
    ok: false,
    error: { kind: 'invalid_response', message },
    retryable: true,
    waitMs: RETRY_WAIT_MS,
  };
}

function budgetExceeded(budget: LlmBudget): LlmFailure {
  return {
    kind: 'budget_exceeded',
    message: `Plafond de coût atteint : ${budget.spentUsd.toFixed(4)} $ dépensés sur ${budget.maxUsd} $.`,
  };
}

/** JSON de la réponse : texte entier s'il commence par `[`, sinon de la première `{` à la dernière `}`. */
export function extractJson(text: string): string | undefined {
  const trimmed = text.trim();
  if (trimmed.startsWith('[')) return trimmed;
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  return start >= 0 && end > start ? trimmed.slice(start, end + 1) : undefined;
}

function parseResponse<T>(
  text: string,
  schema: z.ZodType<T>,
): { ok: true; value: T } | { ok: false; message: string } {
  const quoted = `réponse : « ${quote(text)} »`;
  const json = extractJson(text);
  if (json === undefined) return { ok: false, message: `Réponse sans JSON ; ${quoted}` };
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { ok: false, message: `JSON illisible ; ${quoted}` };
  }
  const result = schema.safeParse(data);
  if (result.success) return { ok: true, value: result.data };
  const issues = result.error.issues
    .map((issue) => `${issue.path.join('.') || '(racine)'} : ${issue.message}`)
    .join(' ; ');
  return { ok: false, message: `Réponse refusée par le schéma (${issues}) ; ${quoted}` };
}

function quote(text: string): string {
  return text.length > QUOTED_RESPONSE_LENGTH ? `${text.slice(0, QUOTED_RESPONSE_LENGTH)}…` : text;
}
