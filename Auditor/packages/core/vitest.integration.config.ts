import { defineProject } from 'vitest/config';

// Tests d'intégration : navigateur Chromium partagé et serveur local des fixtures (voir src/test-support/browser).
export default defineProject({
  test: {
    name: 'core-integration',
    include: ['src/**/*.int.test.ts'],
    globalSetup: ['src/test-support/browser/global-setup.ts'],
    testTimeout: 15_000,
    hookTimeout: 15_000,
  },
});
