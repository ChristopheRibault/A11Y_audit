import { join } from 'node:path';
import { AI_TEXT_ATTEMPT_TIMEOUT_MS } from '../detectors/ai/text/index.ts';
import {
  LlmConfigError,
  UnknownModelPriceError,
  createFileLlmCache,
  createLlmBudget,
  createLlmGateway,
  type LlmBudget,
  type LlmClient,
  type LlmClientConfig,
  type LlmGateway,
  type LlmGatewayOptions,
  type ModelPrice,
} from '../llm/index.ts';
import type { ReportAi } from '../report/index.ts';

/** Variables d'environnement lues (injectées : testable sans toucher à `process.env`). */
export type EngineEnv = Readonly<Record<string, string | undefined>>;

export interface AiOptions {
  /** `false` : `--no-ai`, ou audit créé « sans IA ». */
  enabled: boolean;
  /** `false` : `--no-cache`. */
  cache: boolean;
  /** Plafond de coût de l'audit, en dollars. */
  budgetUsd: number;
}

export interface AiSetupDeps {
  createClient(config: LlmClientConfig): LlmClient;
  /** Défaut : `createLlmGateway`. */
  createGateway?: (client: LlmClient, options: LlmGatewayOptions) => LlmGateway;
  /** Dossier personnel : base du cache par défaut (`~/.cache/a11y-auditor/llm`). */
  homeDir: string;
}

export type AiSetup =
  /** `reason` : pour le résumé ; `notice` : message de la sortie d'erreur. */
  | { kind: 'disabled'; reason: string; notice: string }
  | { kind: 'enabled'; gateway: LlmGateway; budget: LlmBudget; cacheDir: string | null }
  | { kind: 'invalid'; message: string };

const NO_PROVIDER: AiSetup = {
  kind: 'disabled',
  reason: 'aucun fournisseur configuré',
  notice: 'IA désactivée : aucun fournisseur configuré (A11Y_LLM_PROVIDER ou ANTHROPIC_API_KEY).',
};

const PRICE_UNIT = '(dollars par million de jetons)';

/** Valeur d'une variable ; vide = absente. */
function read(env: EngineEnv, name: string): string | undefined {
  const value = env[name];
  return value === undefined || value === '' ? undefined : value;
}

/** Options définies seulement (une variable absente n'ajoute rien). */
function defined(entries: Record<string, string | undefined>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(entries).filter((entry): entry is [string, string] => entry[1] !== undefined),
  );
}

/** Configuration du client ; le fournisseur est vérifié par `createLlmClient`. */
function clientConfig(provider: string, env: EngineEnv): LlmClientConfig {
  const common = {
    model: read(env, 'A11Y_LLM_MODEL'),
    baseUrl: read(env, 'A11Y_LLM_BASE_URL'),
  };
  const options =
    provider === 'anthropic'
      ? {
          ...common,
          effort: read(env, 'A11Y_LLM_EFFORT'),
          apiKey: read(env, 'A11Y_LLM_API_KEY') ?? read(env, 'ANTHROPIC_API_KEY'),
        }
      : { ...common, apiKey: read(env, 'A11Y_LLM_API_KEY') };
  return { provider, ...defined(options) } as LlmClientConfig;
}

/** Prix de l'environnement : les deux ou aucun ; sinon le message d'erreur. */
function readPrice(env: EngineEnv): ModelPrice | undefined | string {
  const input = read(env, 'A11Y_LLM_PRICE_INPUT');
  const output = read(env, 'A11Y_LLM_PRICE_OUTPUT');
  if (input === undefined && output === undefined) return undefined;
  if (input === undefined || output === undefined) {
    return `A11Y_LLM_PRICE_INPUT et A11Y_LLM_PRICE_OUTPUT vont ensemble : définir les deux ${PRICE_UNIT}.`;
  }
  const values: number[] = [];
  for (const [name, raw] of [
    ['A11Y_LLM_PRICE_INPUT', input],
    ['A11Y_LLM_PRICE_OUTPUT', output],
  ] as const) {
    if (!/^\d+(?:[.,]\d+)?$/.test(raw)) {
      return `${name} : nombre positif ou nul attendu, reçu « ${raw} ».`;
    }
    values.push(Number(raw.replace(',', '.')));
  }
  const [inputPerMTok = 0, outputPerMTok = 0] = values;
  return { inputPerMTok, outputPerMTok };
}

/** Configuration de l'IA : désactivée, prête (passerelle, budget, cache) ou invalide (code 2). */
export function setupAi(options: AiOptions, env: EngineEnv, deps: AiSetupDeps): AiSetup {
  if (!options.enabled) {
    return { kind: 'disabled', reason: '--no-ai', notice: 'IA désactivée (--no-ai).' };
  }
  const provider =
    read(env, 'A11Y_LLM_PROVIDER') ??
    (read(env, 'ANTHROPIC_API_KEY') === undefined ? undefined : 'anthropic');
  if (provider === undefined) return NO_PROVIDER;

  const price = readPrice(env);
  if (typeof price === 'string') return { kind: 'invalid', message: price };

  let client: LlmClient;
  try {
    client = deps.createClient(clientConfig(provider, env));
  } catch (error) {
    // Le message de LlmConfigError ne cite jamais la clé.
    if (error instanceof LlmConfigError) return { kind: 'invalid', message: error.message };
    throw error;
  }

  const budget = createLlmBudget(options.budgetUsd);
  const cacheDir = options.cache
    ? (read(env, 'A11Y_LLM_CACHE_DIR') ?? join(deps.homeDir, '.cache', 'a11y-auditor', 'llm'))
    : null;
  try {
    const gateway = (deps.createGateway ?? createLlmGateway)(client, {
      budget,
      timeoutMs: AI_TEXT_ATTEMPT_TIMEOUT_MS,
      ...(price === undefined ? {} : { pricing: { [client.model]: price } }),
      ...(cacheDir === null ? {} : { cache: createFileLlmCache(cacheDir) }),
    });
    return { kind: 'enabled', gateway, budget, cacheDir };
  } catch (error) {
    if (!(error instanceof UnknownModelPriceError)) throw error;
    return {
      kind: 'invalid',
      message: `Prix inconnu pour le modèle « ${error.model} » : définir A11Y_LLM_PRICE_INPUT et A11Y_LLM_PRICE_OUTPUT ${PRICE_UNIT}.`,
    };
  }
}

/** Plafond par défaut : 0,25 $ par page, au moins 1 $. */
export function defaultAiBudgetUsd(pageCount: number): number {
  return Math.max(1, 0.25 * pageCount);
}

/** Bloc `ai` du rapport : lu après l'audit, pour la dépense totale ; `null` sans IA. */
export function aiReportOf(ai: AiSetup): ReportAi | null {
  return ai.kind === 'enabled'
    ? {
        provider: ai.gateway.provider,
        model: ai.gateway.model,
        spentUsd: ai.budget.spentUsd,
        maxUsd: ai.budget.maxUsd,
      }
    : null;
}
