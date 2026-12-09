/** Causes d'échec d'un appel au fournisseur. */
export type LlmErrorKind =
  | 'network'
  | 'timeout'
  | 'rate_limit'
  | 'server'
  | 'auth'
  | 'bad_request'
  | 'refusal'
  | 'truncated';

/** Causes qui justifient une nouvelle tentative. */
export const RETRYABLE_LLM_ERRORS: ReadonlySet<LlmErrorKind> = new Set<LlmErrorKind>([
  'network',
  'timeout',
  'rate_limit',
  'server',
  'truncated',
]);

/** Échec d'un appel : le message ne recopie ni la clé ni les extraits envoyés. */
export class LlmError extends Error {
  override readonly name = 'LlmError';
  readonly kind: LlmErrorKind;
  /** Attente demandée par le fournisseur (`retry-after`, 429 ou 503). */
  readonly retryAfterMs: number | undefined;

  constructor(kind: LlmErrorKind, message: string, options: { retryAfterMs?: number } = {}) {
    super(message);
    this.kind = kind;
    this.retryAfterMs = options.retryAfterMs;
  }
}

/** Configuration de fournisseur refusée. */
export class LlmConfigError extends Error {
  override readonly name = 'LlmConfigError';
}

/** Modèle sans prix connu : un plafond de coût n'aurait pas de sens. */
export class UnknownModelPriceError extends Error {
  override readonly name = 'UnknownModelPriceError';
  readonly model: string;

  constructor(model: string) {
    super(`Prix inconnu pour le modèle « ${model} » : le déclarer dans l'option pricing.`);
    this.model = model;
  }
}

/** Cause d'une réponse HTTP en échec. */
export function kindOfStatus(status: number): LlmErrorKind {
  if (status === 401 || status === 403) return 'auth';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'server';
  return 'bad_request';
}

/** `retry-after` en secondes → millisecondes ; absent ou illisible : `undefined`. */
export function retryAfterMsOf(value: string | null | undefined): number | undefined {
  if (value == null || value.trim() === '') return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

/** Erreur d'une réponse HTTP : statut, message du fournisseur, attente demandée (`retry-after`). */
export function httpError(
  provider: string,
  status: number,
  detail: string | undefined,
  retryAfter: string | null | undefined,
): LlmError {
  const kind = kindOfStatus(status);
  const retryAfterMs = retryAfterMsOf(retryAfter);
  return new LlmError(
    kind,
    `${provider} : HTTP ${status}${detail ? ` : ${detail}` : ''}`,
    retryAfterMs === undefined ? {} : { retryAfterMs },
  );
}

/** Délai de la tentative dépassé. */
export function timeoutError(provider: string): LlmError {
  return new LlmError('timeout', `${provider} : délai dépassé.`);
}

/** Message d'une valeur levée. */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
