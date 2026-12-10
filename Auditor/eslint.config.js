import js from '@eslint/js';
import nextPlugin from '@next/eslint-plugin-next';
import prettier from 'eslint-config-prettier';
import jsxA11y from 'eslint-plugin-jsx-a11y';
import { defineConfig, globalIgnores } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['**/node_modules/', '**/dist/', '**/coverage/', '**/.next/', '**/next-env.d.ts']),
  js.configs.recommended,
  tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        // Chaque fichier est analysé avec le tsconfig.json le plus proche.
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  // Application web (spec 5.1, §3) : accessibilité du JSX et règles de Next.
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    ...jsxA11y.flatConfigs.strict,
    plugins: { 'jsx-a11y': jsxA11y, '@next/next': nextPlugin },
    rules: {
      ...jsxA11y.flatConfigs.strict.rules,
      ...nextPlugin.configs.recommended.rules,
      ...nextPlugin.configs['core-web-vitals'].rules,
      // Règle du routeur « pages » : nos écrans sont des composants serveur, sans JavaScript dans le
      // navigateur ; un lien `<a>` ordinaire suffit (`<Link>` ajouterait un composant client).
      '@next/next/no-html-link-for-pages': 'off',
    },
    settings: { next: { rootDir: 'apps/web/' } },
  },
  // Couche de services (spec 5.1, §4) : indépendante de Next et de React.
  {
    files: ['apps/web/src/server/services/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: '@a11y-auditor/core',
              message: 'Services : point d’entrée léger @a11y-auditor/core/store seulement.',
            },
          ],
          patterns: [
            {
              group: ['next', 'next/*', 'react', 'react/*', 'react-dom', 'react-dom/*'],
              message: 'La couche de services ne dépend ni de Next ni de React (spec 5.1, §4).',
            },
            {
              group: ['@a11y-auditor/core/testing', '@a11y-auditor/core/testing/*'],
              message: 'Outils de test : jamais dans le code des services.',
            },
          ],
        },
      ],
    },
  },
  // Désactive les règles ESLint qui entreraient en conflit avec Prettier.
  prettier,
);
