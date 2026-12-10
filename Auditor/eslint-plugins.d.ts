// eslint-plugin-jsx-a11y ne fournit pas ses types : on déclare la seule forme utilisée par eslint.config.js.
declare module 'eslint-plugin-jsx-a11y' {
  import type { ESLint, Linter } from 'eslint';

  const plugin: ESLint.Plugin & {
    flatConfigs: { recommended: Linter.Config; strict: Linter.Config };
  };
  export default plugin;
}
