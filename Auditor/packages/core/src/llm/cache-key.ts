import { createHash } from 'node:crypto';

/** Ce qui détermine la réponse d'une demande. */
export interface LlmCacheKeyParts {
  /** `LlmClient.identity`. */
  client: string;
  system: string;
  user: string;
  jsonSchema: Record<string, unknown>;
  maxOutputTokens: number;
}

/** Version du format : la changer invalide tout le cache. */
const CACHE_KEY_VERSION = 1;

/** Clé du cache : SHA-256 (hexadécimal) du JSON canonique de la demande. */
export function llmCacheKey(parts: LlmCacheKeyParts): string {
  return createHash('sha256')
    .update(canonicalJson({ ...parts, v: CACHE_KEY_VERSION }))
    .digest('hex');
}

/** JSON sans espace, clés d'objets triées à toute profondeur, ordre des tableaux conservé. */
function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const members = Object.keys(record)
      .sort(compareCodeUnits)
      .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`);
    return `{${members.join(',')}}`;
  }
  return JSON.stringify(value);
}

/** Ordre des unités de code, indépendant de la langue du système. */
function compareCodeUnits(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}
