// Harnais navigateur pour les tests des autres paquets (`@a11y-auditor/core/testing`) : jamais utilisé en production.
// L'export de type rend visible la déclaration des valeurs fournies par le globalSetup (`inject`).
export type {} from './global-setup.ts';
export * from './open-fixture.ts';
