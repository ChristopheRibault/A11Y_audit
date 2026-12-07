import pkg from '../package.json' with { type: 'json' };

/** Identité du moteur, à enregistrer avec les résultats d'audit. */
export const engine = {
  name: pkg.name,
  version: pkg.version,
} as const;
