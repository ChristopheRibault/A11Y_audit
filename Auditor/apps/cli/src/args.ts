import { parseArgs } from 'node:util';

export interface AuditCommand {
  kind: 'audit';
  url: string;
  json: boolean;
  out?: string;
  /** `false` : `--no-ai`. */
  ai: boolean;
  /** `false` : `--no-cache`. */
  cache: boolean;
  /** Plafond de coût de l'IA, en dollars (défaut 1). */
  aiBudgetUsd: number;
}

export type CliCommand = AuditCommand | { kind: 'help' } | { kind: 'usage-error'; message: string };

const OPTIONS = {
  json: { type: 'boolean' },
  out: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
  'no-ai': { type: 'boolean' },
  'no-cache': { type: 'boolean' },
  'ai-budget': { type: 'string' },
} as const;

const DEFAULT_AI_BUDGET_USD = 1;

/** Montant en dollars, positif ou nul, virgule ou point décimal ; sinon le message d'erreur. */
function parseBudget(value: string | boolean | undefined): number | string {
  if (value === undefined) return DEFAULT_AI_BUDGET_USD;
  // Mode non strict : `--ai-budget` sans valeur donne `true`.
  const raw = typeof value === 'string' ? value : '';
  if (!/^\d+(?:[.,]\d+)?$/.test(raw)) {
    return `--ai-budget : montant en dollars attendu (nombre positif ou nul), reçu « ${raw} ».`;
  }
  return Number(raw.replace(',', '.'));
}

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
  const budget = parseBudget(values['ai-budget']);
  if (typeof budget === 'string') return { kind: 'usage-error', message: budget };
  const command: AuditCommand = {
    kind: 'audit',
    url,
    json: values['json'] === true,
    ai: values['no-ai'] !== true,
    cache: values['no-cache'] !== true,
    aiBudgetUsd: budget,
  };
  const out = values['out'];
  if (out === undefined) return command;
  // Mode non strict : `--out` sans valeur donne `true`.
  if (typeof out !== 'string' || out === '') {
    return { kind: 'usage-error', message: '--out : nom de dossier manquant.' };
  }
  return { ...command, out };
}
