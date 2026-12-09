import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { z } from 'zod';

/** Réponse valide gardée : rien de la demande (ni consigne ni extraits). */
export interface LlmCacheEntry {
  /** Valeur validée par le schéma. */
  value: unknown;
  /** Modèle qui a répondu. */
  model: string;
  /** Date de l'écriture (ISO 8601). */
  createdAt: string;
}

export interface LlmCache {
  get(key: string): Promise<LlmCacheEntry | undefined>;
  set(key: string, entry: LlmCacheEntry): Promise<void>;
}

export interface LlmCacheOptions {
  /** Entrée plus ancienne ignorée. Défaut : aucune limite. */
  maxAgeMs?: number;
  /** Horloge (ms), remplaçable dans les tests. */
  now?: () => number;
}

/** Clé hors du format de `llmCacheKey` (64 caractères hexadécimaux minuscules). */
export class InvalidLlmCacheKeyError extends Error {
  override readonly name = 'InvalidLlmCacheKeyError';

  constructor(key: string) {
    super(`Clé de cache LLM invalide : « ${key} ».`);
  }
}

const KEY_FORMAT = /^[0-9a-f]{64}$/;

const EntrySchema = z.object({
  value: z.unknown(),
  model: z.string(),
  createdAt: z.iso.datetime(),
});

/** Entrée trop ancienne pour `maxAgeMs`. */
function isExpired(entry: LlmCacheEntry, { maxAgeMs, now = Date.now }: LlmCacheOptions): boolean {
  return maxAgeMs !== undefined && now() - Date.parse(entry.createdAt) > maxAgeMs;
}

/** Cache en mémoire ; valeurs copiées à l'écriture et à la lecture. */
export function createMemoryLlmCache(options: LlmCacheOptions = {}): LlmCache {
  const entries = new Map<string, LlmCacheEntry>();
  return {
    get(key) {
      const entry = entries.get(key);
      const fresh = entry === undefined || isExpired(entry, options) ? undefined : entry;
      return Promise.resolve(fresh && structuredClone(fresh));
    },
    set(key, entry) {
      entries.set(key, structuredClone(entry));
      return Promise.resolve();
    },
  };
}

/**
 * Cache sur dossier local : `<dir>/<2 premiers caractères>/<clé>.json`, écriture atomique.
 * Fichier absent, illisible ou de forme inattendue : absence.
 */
export function createFileLlmCache(dir: string, options: LlmCacheOptions = {}): LlmCache {
  const pathOf = (key: string) => {
    if (!KEY_FORMAT.test(key)) throw new InvalidLlmCacheKeyError(key);
    return join(dir, key.slice(0, 2), `${key}.json`);
  };
  return {
    async get(key) {
      const path = pathOf(key);
      let text: string;
      try {
        text = await readFile(path, 'utf8');
      } catch (error) {
        if (isNotFound(error)) return undefined;
        throw error;
      }
      const entry = parseEntry(text);
      return entry === undefined || isExpired(entry, options) ? undefined : entry;
    },
    async set(key, entry) {
      const path = pathOf(key);
      await mkdir(dirname(path), { recursive: true });
      // Fichier temporaire puis renommage : jamais d'entrée à moitié écrite.
      const temporary = `${path}.${randomUUID()}.tmp`;
      await writeFile(temporary, JSON.stringify(entry));
      await rename(temporary, path);
    },
  };
}

function parseEntry(text: string): LlmCacheEntry | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  const parsed = EntrySchema.safeParse(data);
  return parsed.success ? parsed.data : undefined;
}

function isNotFound(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
