import { parseArgs } from 'node:util';

export type CliCommand =
  | { kind: 'audit'; url: string; json: boolean; out?: string }
  | { kind: 'help' }
  | { kind: 'usage-error'; message: string };

const OPTIONS = {
  json: { type: 'boolean' },
  out: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
} as const;

/**
 * Arguments de la ligne de commande → commande à exécuter. Ne lève pas d'erreur :
 * un usage incorrect donne `usage-error` avec un message en français.
 */
export function parseCliArgs(argv: readonly string[]): CliCommand {
  // Mode non strict : les options inconnues sont relevées ici, pour un message en français.
  const { values, positionals, tokens } = parseArgs({
    args: [...argv],
    options: OPTIONS,
    allowPositionals: true,
    strict: false,
    tokens: true,
  });

  if (values['help'] === true) return { kind: 'help' };

  const unknown = tokens.find((token) => token.kind === 'option' && !(token.name in OPTIONS));
  if (unknown?.kind === 'option') {
    return { kind: 'usage-error', message: `Option inconnue : ${unknown.rawName}.` };
  }
  if (positionals.length === 0) {
    return { kind: 'usage-error', message: 'URL manquante : a11y-audit <url> [--json].' };
  }
  const [url] = positionals;
  if (positionals.length > 1 || url === undefined) {
    return {
      kind: 'usage-error',
      message: `Il faut une seule URL à la fois (${positionals.length} reçues).`,
    };
  }
  const out = values['out'];
  if (out === undefined) return { kind: 'audit', url, json: values['json'] === true };
  // Mode non strict : `--out` sans valeur donne `true`.
  if (typeof out !== 'string' || out === '') {
    return { kind: 'usage-error', message: '--out : nom de dossier manquant.' };
  }
  return { kind: 'audit', url, json: values['json'] === true, out };
}
