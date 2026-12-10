import { randomUUID } from 'node:crypto';

/**
 * Données passées d'une action à l'écran suivant (saisies et erreurs d'un formulaire, message d'un
 * refus) : gardées en mémoire du processus, retrouvées par un jeton placé dans l'adresse. Application
 * locale, un seul processus ; les plus anciennes sont oubliées au-delà de `MAX_ENTRIES` ou d'une heure.
 */
const MAX_ENTRIES = 100;
const TTL_MS = 60 * 60 * 1000;

interface Entry {
  value: unknown;
  expiresAt: number;
}

// Sur `globalThis` : une seule réserve, même si le module est chargé par plusieurs couches de Next.
const holder = globalThis as { __a11yFlash?: Map<string, Entry> };
const store: Map<string, Entry> = (holder.__a11yFlash ??= new Map<string, Entry>());

/** Garde une valeur ; rend son jeton. */
export function putFlash(value: unknown): string {
  const now = Date.now();
  for (const [token, entry] of store) {
    if (entry.expiresAt <= now || store.size >= MAX_ENTRIES) store.delete(token);
  }
  const token = randomUUID();
  store.set(token, { value, expiresAt: now + TTL_MS });
  return token;
}

/** Valeur d'un jeton ; `undefined` s'il est inconnu, expiré ou absent. */
export function getFlash<T>(token: string | string[] | undefined): T | undefined {
  if (typeof token !== 'string') return undefined;
  const entry = store.get(token);
  if (entry === undefined || entry.expiresAt <= Date.now()) return undefined;
  return entry.value as T;
}
