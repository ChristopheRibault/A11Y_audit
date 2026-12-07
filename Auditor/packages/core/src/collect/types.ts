import type { Page } from 'playwright';

export interface CollectOptions {
  /** Délai maximal du chargement (événement `load`), en millisecondes. Défaut : 30 000. */
  timeoutMs?: number;
  /** Attente supplémentaire et facultative de l'inactivité réseau, en millisecondes. Défaut : 5 000. */
  settleMs?: number;
}

/** Données d'une page chargée, indépendantes de tout détecteur. Le collecteur relève, il ne juge pas. */
export interface PageSnapshot {
  requestedUrl: string;
  /** URL après redirections. */
  finalUrl: string;
  /** Statut HTTP de la réponse finale. */
  status: number;
  contentType: string | null;
  /** `null` : pas de déclaration de type de document. */
  doctype: { name: string; publicId: string; systemId: string } | null;
  /** Attribut `lang` de `<html>`, brut ; `null` s'il est absent. */
  lang: string | null;
  /** `null` : aucun élément `<title>` ; `""` : titre vide. */
  title: string | null;
  /** DOM rendu sérialisé, après exécution des scripts. */
  dom: string;
  /** Capture PNG pleine page. */
  screenshot: Uint8Array;
  viewport: { width: number; height: number };
  browser: { name: string; version: string };
  /** Date ISO 8601 du début de la collecte. */
  collectedAt: string;
  durationMs: number;
  warnings: string[];
}

export type CollectErrorKind =
  'invalid_url' | 'unreachable' | 'timeout' | 'http_status' | 'not_html';

export interface CollectError {
  kind: CollectErrorKind;
  /** Message en français, pour l'utilisateur. */
  message: string;
  /** Statut HTTP, pour `http_status`. */
  status?: number;
  /** Message brut du navigateur, pour le diagnostic. */
  detail?: string;
}

export type CollectResult =
  | {
      ok: true;
      snapshot: PageSnapshot;
      /** Page vivante, laissée ouverte : l'appelant la ferme. */ page: Page;
    }
  | { ok: false; error: CollectError };
