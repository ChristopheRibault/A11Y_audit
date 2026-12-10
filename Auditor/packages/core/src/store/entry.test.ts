import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { runtimeImports } from '../test-support/import-graph.ts';

/** Paquets lourds que l'application ne doit pas charger : navigateur, détecteurs, modèles de langage. */
const HEAVY = ['playwright', '@axe-core', 'axe-core', 'vnu-jar', '@anthropic-ai'];

const heavyIn = (urls: readonly string[]) =>
  urls.filter((url) => HEAVY.some((name) => url.includes(`/node_modules/${name}`)));

const entry = (path: string) => fileURLToPath(new URL(path, import.meta.url));

describe('point d’entrée léger @a11y-auditor/core/store (spec 5.1, §3)', () => {
  it('témoin : le point d’entrée complet du cœur charge bien les paquets lourds', async () => {
    const urls = await runtimeImports(entry('../index.ts'));
    for (const name of ['@axe-core/playwright', 'axe-core', 'vnu-jar', '@anthropic-ai/sdk']) {
      expect(
        urls.some((url) => url.includes(`/node_modules/${name}/`)),
        name,
      ).toBe(true);
    }
  }, 60_000);

  it('store/index.ts ne charge ni Playwright, ni axe-core, ni vnu-jar, ni SDK de modèle', async () => {
    const urls = await runtimeImports(entry('./index.ts'));
    expect(urls.some((url) => url.endsWith('/store/sqlite-repository.ts'))).toBe(true);
    expect(heavyIn(urls)).toEqual([]);
  }, 60_000);

  it('exports : dépôt, référentiel, libellés, types de pages, entrepôt de preuves', async () => {
    const store = await import('./index.ts');
    expect(typeof store.openSqliteAuditRepository).toBe('function');
    expect(typeof store.loadRgaaReferential).toBe('function');
    expect(store.PROPOSED_STATUS_LABELS).toBeDefined();
    expect(store.PAGE_TYPES).toContain('plan-du-site');
    expect(typeof store.createDirectoryArtifactStore).toBe('function');
    // Étape 5.2 : identité du moteur (brouillons créés par l'application).
    expect(store.engine.name).toBe('@a11y-auditor/core');
    expect(store.engine.version).toMatch(/^\d+\.\d+\.\d+/);
  });
});
