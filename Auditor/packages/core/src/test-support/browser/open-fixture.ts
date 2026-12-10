import { chromium, type Browser, type BrowserContext, type Page, type Response } from 'playwright';
import { inject, onTestFinished } from 'vitest';

/** Viewport par défaut (architecture : `desktop`, 1280 px). */
const DEFAULT_VIEWPORT = { width: 1280, height: 800 };

export interface OpenFixtureOptions {
  viewport?: { width: number; height: number };
}

export interface GuardedContextOptions extends OpenFixtureOptions {
  /** Autres origines locales permises en plus du serveur des fixtures (application testée, spec 5.1). */
  allowedOrigins?: readonly string[];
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
 * Nouvelle connexion au navigateur partagé, à fermer par l'appelant : fermer une connexion ne ferme
 * pas le navigateur (code qui lance puis ferme son propre navigateur, spec 5.2).
 */
export function connectSharedBrowser(): Promise<Browser> {
  return chromium.connect(inject('browserWsEndpoint'));
}

/** URL complète d'une fixture (chemin relatif à `fixtures/pages/`), servie par le serveur local. */
export function fixtureUrl(path: string): string {
  return new URL(path, inject('fixturesBaseUrl')).href;
}

export interface GuardedContext {
  context: BrowserContext;
  /** Requêtes vers une autre origine que le serveur local : bloquées, jamais envoyées. */
  blockedRequests: string[];
}

/**
 * Contexte neuf du navigateur partagé (1280 × 800 par défaut, `fr-FR`) dans lequel toute requête
 * hors du serveur local est bloquée : aucun appel réseau réel n'est possible. L'appelant le ferme.
 */
export async function newGuardedContext(
  options: GuardedContextOptions = {},
): Promise<GuardedContext> {
  const allowed = new Set([
    new URL(inject('fixturesBaseUrl')).origin,
    ...(options.allowedOrigins ?? []).map((origin) => new URL(origin).origin),
  ]);
  const browser = await getSharedBrowser();
  const context = await browser.newContext({
    viewport: options.viewport ?? DEFAULT_VIEWPORT,
    locale: 'fr-FR',
  });
  const blockedRequests: string[] = [];
  await context.route('**/*', async (route) => {
    const requestUrl = route.request().url();
    if (allowed.has(new URL(requestUrl).origin)) {
      await route.continue();
    } else {
      blockedRequests.push(requestUrl);
      await route.abort('blockedbyclient');
    }
  });
  return { context, blockedRequests };
}

/**
 * Ouvre une fixture (chemin relatif à `fixtures/pages/`) dans un contexte neuf et attend son chargement.
 * Toute requête hors du serveur local est bloquée : aucun appel réseau réel n'est possible.
 */
export async function openFixture(
  path: string,
  options: OpenFixtureOptions = {},
): Promise<OpenedFixture> {
  const url = fixtureUrl(path);
  const { context, blockedRequests } = await newGuardedContext(options);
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
