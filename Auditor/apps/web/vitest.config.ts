import { defineProject } from 'vitest/config';

// Tests unitaires de l'application : services, design system, accès aux données ; sans navigateur.
export default defineProject({
  test: {
    name: 'web',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'test/**/*.test.ts'],
    exclude: ['**/*.int.test.ts'],
  },
});
