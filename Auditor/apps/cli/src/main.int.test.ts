import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { fixtureUrl } from '@a11y-auditor/core/testing';
import { describe, expect, it } from 'vitest';

const MAIN = fileURLToPath(new URL('./main.ts', import.meta.url));

function withoutAiVariables(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(
      ([name]) => !name.startsWith('A11Y_LLM_') && name !== 'ANTHROPIC_API_KEY',
    ),
  );
}

describe('a11y-audit (vrai binaire, processus séparé)', () => {
  // Lance son propre Chromium, sans garde-fou réseau : la fixture ne référence que des ressources locales.
  it('Node exécute la CLI et core sans compilation : code 0, JSON valide', async () => {
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [MAIN, fixtureUrl('axe/healthy.html'), '--json'],
      // Sans les variables de l'IA : une clé présente sur la machine ne déclenche aucun appel (étape 3.4).
      { timeout: 25_000, env: withoutAiVariables(process.env) },
    );
    const report = JSON.parse(stdout) as Record<string, unknown>;
    expect(report).toMatchObject({ format: 'a11y-auditor/page-audit', rgaaVersion: '4.1.2' });
    expect(report['summary']).toMatchObject({ non_conforme: 0 });
    expect(report['ai']).toBeNull();
  });
});
