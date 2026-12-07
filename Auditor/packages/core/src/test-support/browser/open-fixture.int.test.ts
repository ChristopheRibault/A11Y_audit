import { describe, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { fixtureUrl, newGuardedContext, openFixture, useFixture } from './open-fixture.ts';

describe('openFixture', () => {
  it('sert la fixture et lit son titre, accents compris', async () => {
    const fixture = await openFixture('harness/title.html');
    try {
      expect(await fixture.page.title()).toBe('Page de test — accentuée : éàç');
      expect(fixture.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/harness\/title\.html$/);
    } finally {
      await fixture.close();
    }
  });

  it('renvoie la réponse HTTP : 200, text/html en UTF-8', async () => {
    const fixture = await openFixture('harness/title.html');
    try {
      expect(fixture.response?.status()).toBe(200);
      expect(fixture.response?.headers()['content-type']).toBe('text/html; charset=utf-8');
    } finally {
      await fixture.close();
    }
  });

  it('charge et applique une feuille de style locale', async () => {
    const fixture = await openFixture('harness/styled.html');
    try {
      const color = await fixture.page
        .locator('#styled')
        .evaluate((element) => getComputedStyle(element).color);
      expect(color).toBe('rgb(0, 128, 0)');
      expect(fixture.blockedRequests).toEqual([]);
    } finally {
      await fixture.close();
    }
  });

  it('bloque et consigne toute requête hors du serveur local', async () => {
    const fixture = await openFixture('harness/external.html');
    try {
      expect([...fixture.blockedRequests].sort()).toEqual([
        'https://example.com/harness-image.png',
        'https://example.com/harness-script.js',
      ]);
      const imageLoaded = await fixture.page
        .locator('#remote')
        .evaluate((image: HTMLImageElement) => image.naturalWidth > 0);
      expect(imageLoaded).toBe(false);
    } finally {
      await fixture.close();
    }
  });

  it('isole chaque ouverture dans un contexte neuf (stockage non partagé)', async () => {
    const first = await openFixture('harness/storage.html');
    await first.close();
    const second = await openFixture('harness/storage.html');
    try {
      expect(await second.page.title()).toBe('visites : 1');
    } finally {
      await second.close();
    }
  });

  it('utilise un viewport de 1280 × 800 par défaut', async () => {
    const fixture = await openFixture('harness/title.html');
    try {
      expect(fixture.page.viewportSize()).toEqual({ width: 1280, height: 800 });
      expect(await fixture.page.evaluate(() => window.innerWidth)).toBe(1280);
    } finally {
      await fixture.close();
    }
  });

  it('respecte le viewport demandé', async () => {
    const fixture = await openFixture('harness/title.html', {
      viewport: { width: 320, height: 640 },
    });
    try {
      expect(await fixture.page.evaluate(() => window.innerWidth)).toBe(320);
    } finally {
      await fixture.close();
    }
  });

  it('règle la langue du navigateur sur fr-FR', async () => {
    const fixture = await openFixture('harness/title.html');
    try {
      expect(await fixture.page.evaluate(() => navigator.language)).toBe('fr-FR');
    } finally {
      await fixture.close();
    }
  });

  it('close ferme la page et son contexte', async () => {
    const fixture = await openFixture('harness/title.html');
    await fixture.close();
    expect(fixture.page.isClosed()).toBe(true);
  });
});

describe('useFixture', () => {
  let pageFromPreviousTest: Page | undefined;

  it('ouvre la fixture pour le test en cours', async () => {
    const fixture = await useFixture('harness/title.html');
    pageFromPreviousTest = fixture.page;
    expect(await fixture.page.title()).toBe('Page de test — accentuée : éàç');
  });

  it('a fermé automatiquement la page à la fin du test précédent', () => {
    expect(pageFromPreviousTest?.isClosed()).toBe(true);
  });
});

describe('fixtureUrl', () => {
  it('construit l’URL complète d’une fixture servie en local', () => {
    expect(fixtureUrl('harness/title.html')).toMatch(
      /^http:\/\/127\.0\.0\.1:\d+\/harness\/title\.html$/,
    );
  });
});

describe('newGuardedContext', () => {
  it('crée un contexte 1280 × 800 en fr-FR qui bloque les requêtes extérieures', async () => {
    const { context, blockedRequests } = await newGuardedContext();
    try {
      const page = await context.newPage();
      await page.goto(fixtureUrl('harness/external.html'));
      expect(page.viewportSize()).toEqual({ width: 1280, height: 800 });
      expect(await page.evaluate(() => navigator.language)).toBe('fr-FR');
      expect([...blockedRequests].sort()).toEqual([
        'https://example.com/harness-image.png',
        'https://example.com/harness-script.js',
      ]);
    } finally {
      await context.close();
    }
  });

  it('respecte le viewport demandé', async () => {
    const { context } = await newGuardedContext({ viewport: { width: 320, height: 640 } });
    try {
      const page = await context.newPage();
      expect(page.viewportSize()).toEqual({ width: 320, height: 640 });
    } finally {
      await context.close();
    }
  });
});
