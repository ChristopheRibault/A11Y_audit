import type { BrowserContext, Page } from 'playwright';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fixtureUrl, newGuardedContext } from '../test-support/browser/open-fixture.ts';
import { loadPage } from './index.ts';

// Étape 2.1 : chargement d'une page neuve pour un détecteur dynamique. Mêmes règles que le collecteur,
// dont les tests couvrent le reste des cas d'erreur (le collecteur s'appuie sur loadPage).
let context: BrowserContext;
let page: Page;

beforeEach(async () => {
  ({ context } = await newGuardedContext());
  page = await context.newPage();
});

afterEach(async () => {
  await context.close();
});

describe('loadPage', () => {
  it('charge la page : statut, type, aucun avertissement ; la page reste ouverte', async () => {
    const result = await loadPage(page, fixtureUrl('collector/html5.html'), { settleMs: 0 });
    expect(result).toEqual({
      ok: true,
      status: 200,
      contentType: 'text/html; charset=utf-8',
      warnings: [],
    });
    expect(page.url()).toBe(fixtureUrl('collector/html5.html'));
    expect(await page.title()).toBe('Collecteur : page HTML5');
    expect(page.isClosed()).toBe(false);
  });

  it('suit les redirections', async () => {
    const result = await loadPage(page, fixtureUrl('__test/redirect?to=/collector/html5.html'), {
      settleMs: 0,
    });
    expect(result.ok).toBe(true);
    expect(page.url()).toBe(fixtureUrl('collector/html5.html'));
  });

  it('inactivité réseau non atteinte : chargement réussi avec un avertissement', async () => {
    const result = await loadPage(page, fixtureUrl('collector/late-content.html'), {
      settleMs: 100,
    });
    if (!result.ok) throw new Error('réussite attendue');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/réseau/);
  });

  it('fixture absente → http_status 404', async () => {
    const result = await loadPage(page, fixtureUrl('collector/absente.html'));
    expect(result).toMatchObject({ ok: false, error: { kind: 'http_status', status: 404 } });
  });

  it('fichier non HTML → not_html', async () => {
    const result = await loadPage(page, fixtureUrl('harness/assets/file.xyz'));
    expect(result).toMatchObject({ ok: false, error: { kind: 'not_html' } });
  });

  it('URL invalide → invalid_url', async () => {
    const result = await loadPage(page, 'ftp://exemple.fr/');
    expect(result).toMatchObject({ ok: false, error: { kind: 'invalid_url' } });
  });
});
