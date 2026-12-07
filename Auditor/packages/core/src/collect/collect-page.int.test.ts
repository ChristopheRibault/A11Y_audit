import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { BrowserContext } from 'playwright';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  fixtureUrl,
  getSharedBrowser,
  newGuardedContext,
} from '../test-support/browser/open-fixture.ts';
import { collectPage, createAuditContext, type CollectResult, type PageSnapshot } from './index.ts';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

let context: BrowserContext;

beforeEach(async () => {
  ({ context } = await newGuardedContext());
});

afterEach(async () => {
  await context.close();
});

/** Collecte une fixture et vérifie qu'elle a réussi. */
async function collectOk(
  path: string,
  options = {},
): Promise<{ snapshot: PageSnapshot; result: CollectResult }> {
  const result = await collectPage(context, fixtureUrl(path), options);
  if (!result.ok)
    throw new Error(`Collecte inattendue en échec : ${result.error.kind} ${result.error.message}`);
  return { snapshot: result.snapshot, result };
}

/** Port local sur lequel plus rien n'écoute. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((done) => server.close(() => done()));
  return port;
}

describe('collectPage : instantané', () => {
  it('page HTML5 complète', async () => {
    const { snapshot } = await collectOk('collector/html5.html');
    expect(snapshot.requestedUrl).toBe(fixtureUrl('collector/html5.html'));
    expect(snapshot.finalUrl).toBe(snapshot.requestedUrl);
    expect(snapshot.status).toBe(200);
    expect(snapshot.contentType).toBe('text/html; charset=utf-8');
    expect(snapshot.doctype).toEqual({ name: 'html', publicId: '', systemId: '' });
    expect(snapshot.lang).toBe('fr');
    expect(snapshot.title).toBe('Collecteur : page HTML5');
    expect(snapshot.dom).toContain('<h1>Page HTML5 complète</h1>');
    expect(snapshot.viewport).toEqual({ width: 1280, height: 800 });
    expect(snapshot.warnings).toEqual([]);
  });

  it('sérialise le document complet : le DOM rendu commence par son doctype', async () => {
    const { snapshot } = await collectOk('collector/html5.html');
    expect(snapshot.dom.startsWith('<!DOCTYPE html>')).toBe(true);
    const withoutDoctype = await collectOk('collector/no-doctype.html');
    expect(withoutDoctype.snapshot.dom).not.toMatch(/<!DOCTYPE/i);
  });

  it('doctype absent → null', async () => {
    const { snapshot } = await collectOk('collector/no-doctype.html');
    expect(snapshot.doctype).toBeNull();
  });

  it('doctype XHTML 1.0 Strict avec identifiants public et système', async () => {
    const { snapshot } = await collectOk('collector/xhtml-doctype.html');
    expect(snapshot.doctype).toEqual({
      name: 'html',
      publicId: '-//W3C//DTD XHTML 1.0 Strict//EN',
      systemId: 'http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd',
    });
  });

  it('langue absente → null ; langue anglaise → "en"', async () => {
    expect((await collectOk('collector/no-lang.html')).snapshot.lang).toBeNull();
    expect((await collectOk('collector/lang-en.html')).snapshot.lang).toBe('en');
  });

  it('titre absent → null ; titre vide → ""', async () => {
    expect((await collectOk('collector/no-title.html')).snapshot.title).toBeNull();
    expect((await collectOk('collector/empty-title.html')).snapshot.title).toBe('');
  });

  it('reflète le DOM rendu, après exécution des scripts', async () => {
    const { snapshot } = await collectOk('collector/scripted.html');
    expect(snapshot.title).toBe('Titre modifié par script');
    expect(snapshot.dom).toContain('<p id="added-by-script">Paragraphe ajouté par script</p>');
  });

  it('attend l’inactivité réseau : le contenu tardif est présent', async () => {
    const { snapshot } = await collectOk('collector/late-content.html', { settleMs: 5000 });
    expect(snapshot.dom).toContain('<p id="late">Contenu arrivé tardivement</p>');
    expect(snapshot.warnings).toEqual([]);
  });

  it('inactivité réseau non atteinte : collecte réussie avec un avertissement', async () => {
    const { snapshot } = await collectOk('collector/late-content.html', { settleMs: 100 });
    expect(snapshot.dom).not.toContain('id="late"');
    expect(snapshot.warnings).toHaveLength(1);
    expect(snapshot.warnings[0]).toMatch(/réseau/);
  });

  it('suit les redirections : URL finale = cible, URL demandée conservée', async () => {
    const requested = fixtureUrl('__test/redirect?to=/collector/html5.html');
    const result = await collectPage(context, requested);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.snapshot.requestedUrl).toBe(requested);
    expect(result.snapshot.finalUrl).toBe(fixtureUrl('collector/html5.html'));
    expect(result.snapshot.status).toBe(200);
  });

  it('produit une capture PNG pleine page à la largeur du viewport', async () => {
    const { snapshot } = await collectOk('collector/html5.html');
    expect([...snapshot.screenshot.slice(0, 8)]).toEqual(PNG_SIGNATURE);
    const width = new DataView(
      snapshot.screenshot.buffer,
      snapshot.screenshot.byteOffset,
    ).getUint32(16);
    expect(width).toBe(1280);
  });

  it('enregistre le navigateur, la date et la durée de collecte', async () => {
    const before = Date.now();
    const { snapshot } = await collectOk('collector/html5.html');
    expect(snapshot.browser.name).toBe('chromium');
    expect(snapshot.browser.version).toMatch(/^\d+\.\d+/);
    expect(Date.parse(snapshot.collectedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(Number.isInteger(snapshot.durationMs)).toBe(true);
    expect(snapshot.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('laisse la page vivante ouverte et utilisable par les détecteurs', async () => {
    const { result } = await collectOk('collector/html5.html');
    if (!result.ok) return;
    expect(result.page.isClosed()).toBe(false);
    expect(await result.page.locator('h1').textContent()).toBe('Page HTML5 complète');
  });
});

describe('collectPage : erreurs qualifiées', () => {
  it.each(['', 'pas une url', 'file:///etc/passwd', 'javascript:alert(1)', 'ftp://example.fr/'])(
    'URL %j → invalid_url, sans ouvrir de page',
    async (url) => {
      const result = await collectPage(context, url);
      expect(result).toMatchObject({ ok: false, error: { kind: 'invalid_url' } });
      expect(context.pages()).toHaveLength(0);
    },
  );

  it('fixture absente → http_status 404', async () => {
    const result = await collectPage(context, fixtureUrl('collector/absente.html'));
    expect(result).toMatchObject({ ok: false, error: { kind: 'http_status', status: 404 } });
  });

  it('erreur serveur → http_status 500', async () => {
    const result = await collectPage(context, fixtureUrl('__test/status/500'));
    expect(result).toMatchObject({ ok: false, error: { kind: 'http_status', status: 500 } });
  });

  it('délai dépassé → timeout', async () => {
    const result = await collectPage(
      context,
      fixtureUrl('__test/delay/3000/collector/html5.html'),
      {
        timeoutMs: 500,
      },
    );
    expect(result).toMatchObject({ ok: false, error: { kind: 'timeout' } });
  });

  // Le garde-fou du harnais bloquerait ce port (autre origine que le serveur de fixtures) : contexte sans
  // garde-fou, sans risque puisque la cible est un port fermé de la machine locale.
  it('connexion refusée → unreachable, message en français et détail brut', async () => {
    const unguarded = await createAuditContext(await getSharedBrowser());
    try {
      const result = await collectPage(unguarded, `http://127.0.0.1:${await closedPort()}/`);
      if (result.ok) throw new Error('échec attendu');
      expect(result.error.kind).toBe('unreachable');
      expect(result.error.message).not.toMatch(/net::/);
      expect(result.error.detail).toMatch(/ERR_CONNECTION_REFUSED/);
      expect(unguarded.pages()).toHaveLength(0);
    } finally {
      await unguarded.close();
    }
  });

  it('requête bloquée par le garde-fou → unreachable', async () => {
    const result = await collectPage(context, 'https://example.com/');
    expect(result).toMatchObject({ ok: false, error: { kind: 'unreachable' } });
    if (!result.ok) expect(result.error.detail).toMatch(/ERR_BLOCKED_BY_CLIENT/);
  });

  it('téléchargement (fichier binaire) → not_html', async () => {
    const result = await collectPage(context, fixtureUrl('harness/assets/file.xyz'));
    expect(result).toMatchObject({ ok: false, error: { kind: 'not_html' } });
  });

  it('contenu affiché mais non HTML (SVG) → not_html', async () => {
    const result = await collectPage(context, fixtureUrl('harness/assets/icon.svg'));
    expect(result).toMatchObject({ ok: false, error: { kind: 'not_html' } });
  });

  it('ne laisse aucune page ouverte après une erreur', async () => {
    await collectPage(context, fixtureUrl('collector/absente.html'));
    await collectPage(context, fixtureUrl('__test/status/500'));
    await collectPage(context, fixtureUrl('__test/delay/3000/collector/html5.html'), {
      timeoutMs: 300,
    });
    await collectPage(context, fixtureUrl('harness/assets/file.xyz'));
    await collectPage(context, fixtureUrl('harness/assets/icon.svg'));
    expect(context.pages()).toHaveLength(0);
  });
});

describe('createAuditContext', () => {
  it('crée un contexte 1280 × 800 en fr-FR par défaut', async () => {
    const auditContext = await createAuditContext(await getSharedBrowser());
    try {
      const page = await auditContext.newPage();
      expect(page.viewportSize()).toEqual({ width: 1280, height: 800 });
      expect(await page.evaluate(() => navigator.language)).toBe('fr-FR');
    } finally {
      await auditContext.close();
    }
  });

  it('accepte un autre viewport', async () => {
    const auditContext = await createAuditContext(await getSharedBrowser(), {
      viewport: { width: 320, height: 640 },
    });
    try {
      const page = await auditContext.newPage();
      expect(page.viewportSize()).toEqual({ width: 320, height: 640 });
    } finally {
      await auditContext.close();
    }
  });
});
