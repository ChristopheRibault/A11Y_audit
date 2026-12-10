import { defineProject } from 'vitest/config';

// Tests d'intégration : application construite une fois, démarrée sur 127.0.0.1, navigateur partagé du cœur.
export default defineProject({
  test: {
    name: 'web-integration',
    include: ['test/**/*.int.test.ts'],
    globalSetup: ['test/global-setup.ts'],
    testTimeout: 120_000,
    hookTimeout: 240_000,
  },
});
