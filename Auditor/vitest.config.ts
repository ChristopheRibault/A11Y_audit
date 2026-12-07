import { defineConfig } from 'vitest/config';

// Lance les tests de tous les paquets du workspace en une seule passe.
export default defineConfig({
  test: {
    projects: ['packages/*'],
  },
});
