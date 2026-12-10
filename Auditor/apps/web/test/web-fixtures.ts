/** Données communes au globalSetup et aux tests d'intégration de l'application. */
export const AUDIT_ID = '6f1c3b9e-1d2a-4c55-9a0e-1f2e3d4c5b6a';
export const OTHER_ID = '0b7e2a4c-8d1f-4e3a-b5c6-7d8e9f0a1b2c';

export interface WebServers {
  /** Base remplie : audit « Essai » (2 décisions), audit sans nom plus récent. */
  full: string;
  /** `A11Y_DATA_DIR` sans base. */
  noDatabase: string;
  /** Sans `A11Y_DATA_DIR`. */
  notConfigured: string;
  /** Dossier de données de l'instance `full` (ajout d'un audit pendant les tests). */
  dataDir: string;
}
