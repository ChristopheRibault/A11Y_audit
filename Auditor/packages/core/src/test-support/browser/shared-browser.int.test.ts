import { describe, expect, inject, it } from 'vitest';
import { getSharedBrowser } from './open-fixture.ts';

// Le navigateur est lancé une seule fois par le globalSetup ; chaque fichier de test s'y connecte.
describe('navigateur partagé', () => {
  it('le globalSetup fournit l’adresse du serveur de fixtures et celle du navigateur', () => {
    expect(inject('fixturesBaseUrl')).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(inject('browserWsEndpoint')).toMatch(/^ws:\/\//);
  });

  it('se connecte au navigateur Chromium partagé', async () => {
    const browser = await getSharedBrowser();
    expect(browser.isConnected()).toBe(true);
    expect(browser.browserType().name()).toBe('chromium');
  });

  it('réutilise la même connexion dans un fichier de test', async () => {
    expect(await getSharedBrowser()).toBe(await getSharedBrowser());
  });
});
