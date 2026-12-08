import { defineProject } from 'vitest/config';

// Tests d'intégration : même harnais que core (serveur des fixtures, navigateur partagé).
export default defineProject({
  test: {
    name: 'cli-integration',
    include: ['src/**/*.int.test.ts'],
    globalSetup: ['../../packages/core/src/test-support/browser/global-setup.ts'],
    testTimeout: 30_000,
    hookTimeout: 15_000,
  },
});
