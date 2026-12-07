import type { CollectError } from './types.ts';

/** Messages pour les codes d'erreur réseau de Chromium les plus courants. */
const NETWORK_MESSAGES: Record<string, string> = {
  ERR_NAME_NOT_RESOLVED: 'Nom de domaine introuvable.',
  ERR_CONNECTION_REFUSED: 'Connexion refusée par le serveur.',
  ERR_CONNECTION_RESET: 'Connexion interrompue par le serveur.',
  ERR_EMPTY_RESPONSE: 'Le serveur a fermé la connexion sans répondre.',
  ERR_BLOCKED_BY_CLIENT: 'Requête bloquée par le navigateur (garde-fou réseau).',
  ERR_INTERNET_DISCONNECTED: 'Pas de connexion à Internet.',
};

/**
 * Qualifie l'erreur levée par le navigateur pendant la navigation. Fonction pure : testée sur des messages enregistrés.
 * Un message inconnu est classé « inaccessible », avec le message brut conservé : on ne masque rien.
 */
export function classifyNavigationError(raw: string): CollectError {
  if (/Timeout \d+ms exceeded/.test(raw)) {
    return {
      kind: 'timeout',
      message: "Délai de chargement dépassé : la page n'a pas fini de se charger à temps.",
      detail: raw,
    };
  }
  if (raw.includes('Download is starting')) {
    return {
      kind: 'not_html',
      message: "La réponse n'est pas une page HTML : le navigateur a déclenché un téléchargement.",
      detail: raw,
    };
  }
  const code = /net::(ERR_[A-Z_]+)/.exec(raw)?.[1];
  if (code?.startsWith('ERR_CERT_')) {
    return { kind: 'unreachable', message: 'Certificat de sécurité invalide.', detail: raw };
  }
  const known = code === undefined ? undefined : NETWORK_MESSAGES[code];
  return {
    kind: 'unreachable',
    message:
      known ??
      (code === undefined
        ? 'Page inaccessible : erreur inattendue du navigateur.'
        : `Page inaccessible (${code}).`),
    detail: raw,
  };
}
