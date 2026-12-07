import { defineProject } from 'vitest/config';

// Tests unitaires : logique pure, sans navigateur.
export default defineProject({
  test: {
    name: 'core',
    include: ['src/**/*.test.ts'],
    exclude: ['src/**/*.int.test.ts'],
  },
});
