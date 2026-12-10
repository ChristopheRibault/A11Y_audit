import pkg from '../package.json' with { type: 'json' };

/** Identité du moteur, à enregistrer avec les résultats d'audit. */
export const engine = {
  name: pkg.name,
  version: pkg.version,
} as const;

export * from './aggregate/index.ts';
export * from './artifacts/index.ts';
export * from './collect/index.ts';
export * from './detectors/ai/extract/index.ts';
export * from './detectors/ai/text/index.ts';
export * from './detectors/dynamic/focus-visible/index.ts';
export * from './detectors/dynamic/keyboard/index.ts';
export * from './detectors/dynamic/reflow/index.ts';
export * from './detectors/dynamic/skip-link/index.ts';
export * from './detectors/dynamic/text-fit/index.ts';
export * from './detectors/dynamic/new-window/index.ts';
export * from './detectors/dynamic/orientation/index.ts';
export * from './detectors/dynamic/autoplay/index.ts';
export * from './detectors/static/axe/index.ts';
export * from './detectors/static/dom-inventory/index.ts';
export * from './detectors/static/html-checks/index.ts';
export * from './detectors/static/nu-html/index.ts';
export * from './detectors/sample/site-consistency/index.ts';
export * from './llm/index.ts';
export * from './model/index.ts';
export * from './orchestrate/index.ts';
export * from './referential/index.ts';
export * from './report/index.ts';
export * from './sample/index.ts';
export * from './store/index.ts';
