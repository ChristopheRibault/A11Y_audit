import type { Browser, BrowserContext, Page } from 'playwright';
import { classifyNavigationError } from './navigation-errors.ts';
import type { CollectError, CollectOptions, CollectResult, PageSnapshot } from './types.ts';
import { parseAuditUrl } from './url.ts';

const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_SETTLE_MS = 5_000;
const DEFAULT_VIEWPORT = { width: 1280, height: 800 };
const HTML_CONTENT_TYPES = ['text/html', 'application/xhtml+xml'];

/** Contexte de navigateur aux réglages d'audit par défaut (1280 × 800, `fr-FR`). L'appelant le ferme. */
export function createAuditContext(
  browser: Browser,
  options: { viewport?: { width: number; height: number } } = {},
): Promise<BrowserContext> {
  return browser.newContext({ viewport: options.viewport ?? DEFAULT_VIEWPORT, locale: 'fr-FR' });
}

function isHtml(contentType: string | null): boolean {
  const mediaType = contentType?.split(';', 1)[0]?.trim().toLowerCase();
  return mediaType !== undefined && HTML_CONTENT_TYPES.includes(mediaType);
}

/** Exécuté dans la page : relève doctype, langue et titre, sans rien modifier. */
function extractPageInfo(): Pick<PageSnapshot, 'doctype' | 'lang' | 'title'> {
  const { doctype } = document;
  const titleElement = document.getElementsByTagNameNS('http://www.w3.org/1999/xhtml', 'title')[0];
  return {
    doctype: doctype
      ? { name: doctype.name, publicId: doctype.publicId, systemId: doctype.systemId }
      : null,
    lang: document.documentElement.getAttribute('lang'),
    title: titleElement === undefined ? null : document.title,
  };
}

type Loaded =
  { ok: true; status: number; contentType: string | null } | { ok: false; error: CollectError };

/** Résultat du chargement d'une page. */
export type LoadPageResult =
  | { ok: true; status: number; contentType: string | null; warnings: string[] }
  | { ok: false; error: CollectError };

function invalidUrl(url: string): { ok: false; error: CollectError } {
  return {
    ok: false,
    error: {
      kind: 'invalid_url',
      message: `Adresse invalide ou non prise en charge (http ou https attendu) : « ${url} ».`,
    },
  };
}

/**
 * Charge `url` dans `page` comme le collecteur : événement `load` (statut HTTP et type vérifiés),
 * puis attente facultative de l'inactivité réseau (`settleMs`, avertissement si elle n'est pas atteinte).
 * La page n'est jamais fermée : elle appartient à l'appelant.
 */
export async function loadPage(
  page: Page,
  url: string,
  options: CollectOptions = {},
): Promise<LoadPageResult> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, settleMs = DEFAULT_SETTLE_MS } = options;
  const target = parseAuditUrl(url);
  if (target === undefined) return invalidUrl(url);

  const loaded = await load(page, target.href, timeoutMs);
  if (!loaded.ok) return loaded;

  const warnings: string[] = [];
  if (settleMs > 0) {
    await page.waitForLoadState('networkidle', { timeout: settleMs }).catch(() => {
      warnings.push(
        `Inactivité réseau non atteinte après ${settleMs} ms : du contenu chargé ensuite peut manquer.`,
      );
    });
  }
  return { ...loaded, warnings };
}

async function load(page: Page, url: string, timeoutMs: number): Promise<Loaded> {
  let response;
  try {
    response = await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
  } catch (error) {
    return {
      ok: false,
      error: classifyNavigationError(error instanceof Error ? error.message : String(error)),
    };
  }
  if (response === null) {
    return {
      ok: false,
      error: { kind: 'unreachable', message: "La page n'a renvoyé aucune réponse." },
    };
  }
  const status = response.status();
  if (status >= 400) {
    return {
      ok: false,
      error: {
        kind: 'http_status',
        status,
        message: `La page a répondu par une erreur HTTP ${status}.`,
      },
    };
  }
  const contentType = response.headers()['content-type'] ?? null;
  if (!isHtml(contentType)) {
    return {
      ok: false,
      error: {
        kind: 'not_html',
        message: `La réponse n'est pas une page HTML (type : ${contentType ?? 'non précisé'}).`,
      },
    };
  }
  return { ok: true, status, contentType };
}

/**
 * Ouvre l'URL dans le contexte fourni, attend son chargement et relève un instantané.
 * En cas de succès, la page reste ouverte pour les détecteurs ; en cas d'échec, elle est fermée.
 * Ne lève pas d'exception pour une page inauditable : renvoie `{ ok: false, error }`.
 */
export async function collectPage(
  context: BrowserContext,
  url: string,
  options: CollectOptions = {},
): Promise<CollectResult> {
  const startedAt = performance.now();
  const collectedAt = new Date().toISOString();
  // Adresse vérifiée avant d'ouvrir une page (aucune page ouverte pour une adresse refusée).
  if (parseAuditUrl(url) === undefined) return invalidUrl(url);

  const page = await context.newPage();
  let keepOpen = false;
  try {
    const loaded = await loadPage(page, url, options);
    if (!loaded.ok) return loaded;

    const info = await page.evaluate(extractPageInfo);
    const dom = await page.content();
    const screenshot = new Uint8Array(await page.screenshot({ fullPage: true }));
    const browser = context.browser();

    const snapshot: PageSnapshot = {
      requestedUrl: url,
      finalUrl: page.url(),
      status: loaded.status,
      contentType: loaded.contentType,
      ...info,
      dom,
      screenshot,
      viewport: page.viewportSize() ?? { width: 0, height: 0 },
      browser: {
        name: browser?.browserType().name() ?? 'inconnu',
        version: browser?.version() ?? 'inconnue',
      },
      collectedAt,
      durationMs: Math.round(performance.now() - startedAt),
      warnings: loaded.warnings,
    };
    keepOpen = true;
    return { ok: true, snapshot, page };
  } finally {
    if (!keepOpen) await page.close();
  }
}
