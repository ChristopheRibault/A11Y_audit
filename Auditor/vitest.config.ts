import { defineConfig } from 'vitest/config';

// Lance les tests de tous les paquets en une seule passe : projets unitaires et projets d'intégration (*-integration).
export default defineConfig({
  test: {
    projects: [
      'packages/*/vitest.config.ts',
      'packages/*/vitest.integration.config.ts',
      'apps/*/vitest.config.ts',
      'apps/*/vitest.integration.config.ts',
    ],
  },
});
