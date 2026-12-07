import { chromium, type Browser, type Page, type Response } from 'playwright';
import { inject, onTestFinished } from 'vitest';

/** Viewport par défaut (architecture : `desktop`, 1280 px). */
const DEFAULT_VIEWPORT = { width: 1280, height: 800 };

export interface OpenFixtureOptions {
  viewport?: { width: number; height: number };
}

export interface OpenedFixture {
  page: Page;
  /** URL complète servie. */
  url: string;
  response: Response | null;
  /** Requêtes vers une autre origine que le serveur local : bloquées, jamais envoyées. */
  blockedRequests: string[];
  /** Ferme le contexte (et donc la page). */
  close(): Promise<void>;
}

let sharedBrowser: Promise<Browser> | undefined;

/** Connexion (unique par fichier de test) au navigateur lancé par le globalSetup. */
export function getSharedBrowser(): Promise<Browser> {
  sharedBrowser ??= chromium.connect(inject('browserWsEndpoint'));
  return sharedBrowser;
}

/**
 * Ouvre une fixture (chemin relatif à `fixtures/pages/`) dans un contexte neuf et attend son chargement.
 * Toute requête hors du serveur local est bloquée : aucun appel réseau réel n'est possible.
 */
export async function openFixture(
  path: string,
  options: OpenFixtureOptions = {},
): Promise<OpenedFixture> {
  const baseUrl = inject('fixturesBaseUrl');
  const localOrigin = new URL(baseUrl).origin;
  const url = new URL(path, baseUrl).href;

  const browser = await getSharedBrowser();
  const context = await browser.newContext({
    viewport: options.viewport ?? DEFAULT_VIEWPORT,
    locale: 'fr-FR',
  });
  const blockedRequests: string[] = [];
  await context.route('**/*', async (route) => {
    const requestUrl = route.request().url();
    if (new URL(requestUrl).origin === localOrigin) {
      await route.continue();
    } else {
      blockedRequests.push(requestUrl);
      await route.abort('blockedbyclient');
    }
  });

  try {
    const page = await context.newPage();
    const response = await page.goto(url, { waitUntil: 'load' });
    return { page, url, response, blockedRequests, close: () => context.close() };
  } catch (error) {
    await context.close();
    throw error;
  }
}

/** Comme `openFixture`, mais ferme automatiquement la fixture à la fin du test en cours. */
export async function useFixture(
  path: string,
  options: OpenFixtureOptions = {},
): Promise<OpenedFixture> {
  const fixture = await openFixture(path, options);
  onTestFinished(() => fixture.close());
  return fixture;
}
