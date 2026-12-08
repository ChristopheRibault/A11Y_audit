import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, resolve, sep } from 'node:path';

/** Types servis : on n'en ajoute un qu'avec une fixture et un test qui l'exigent. */
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wav': 'audio/wav',
};

export interface FixtureServer {
  /** URL de base, terminée par `/` (ex. `http://127.0.0.1:53124/`). */
  baseUrl: string;
  close(): Promise<void>;
}

/**
 * Chemin du fichier demandé, ou `undefined` s'il sort du dossier des fixtures ou est illisible.
 * Le chemin est décodé avant contrôle : `%2e%2e` et `%2f` ne permettent pas de remonter.
 */
function resolveInside(rootDir: string, rawUrl: string): string | undefined {
  const pathname = rawUrl.split(/[?#]/, 1)[0] ?? '';
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return undefined;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return undefined;
  const filePath = resolve(rootDir, `.${decoded}`);
  return filePath.startsWith(rootDir + sep) ? filePath : undefined;
}

function sendStatus(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(message);
}

async function serveFile(
  rootDir: string,
  rawPath: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const filePath = resolveInside(rootDir, rawPath);
  const isFile = filePath !== undefined && (await stat(filePath).catch(() => undefined))?.isFile();
  if (filePath === undefined || isFile !== true) {
    sendStatus(res, 404, 'Fixture introuvable');
    return;
  }
  const body = await readFile(filePath);
  res.writeHead(200, {
    'Content-Type': CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(req.method === 'HEAD' ? undefined : body);
}

const TEST_ROUTE_PREFIX = '/__test/';

/**
 * Routes réservées aux tests, pour simuler ce qu'une fixture statique ne sait pas produire :
 * - `/__test/status/<code>` : réponse vide avec ce statut ;
 * - `/__test/delay/<ms>/<chemin>` : la fixture `<chemin>`, servie après `<ms>` millisecondes ;
 * - `/__test/redirect?to=<chemin local>` : redirection 302 (cible locale uniquement) ;
 * - `/__test/once/<id>/<chemin>` : la fixture `<chemin>` à la première requête GET pour `<id>`, 503 ensuite
 *   (page qui se charge une fois puis plus : collecte réussie, rechargement en échec).
 */
async function handleTestRoute(
  rootDir: string,
  servedOnce: Set<string>,
  rawUrl: string,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const [pathname = '', query = ''] = rawUrl.split('?', 2);

  const status = /^\/__test\/status\/([1-5]\d\d)$/.exec(pathname);
  if (status?.[1] !== undefined) {
    sendStatus(res, Number(status[1]), '');
    return;
  }

  const delay = /^\/__test\/delay\/(\d+)(\/.*)$/.exec(pathname);
  if (delay?.[1] !== undefined && delay[2] !== undefined) {
    await new Promise((done) => setTimeout(done, Number(delay[1])));
    await serveFile(rootDir, delay[2], req, res);
    return;
  }

  const once = /^\/__test\/once\/([\w-]+)(\/.*)$/.exec(pathname);
  if (once?.[1] !== undefined && once[2] !== undefined) {
    if (servedOnce.has(once[1])) {
      sendStatus(res, 503, 'Déjà servie');
      return;
    }
    if (req.method === 'GET') servedOnce.add(once[1]);
    await serveFile(rootDir, once[2], req, res);
    return;
  }

  if (pathname === '/__test/redirect') {
    const target = new URLSearchParams(query).get('to') ?? '';
    const isLocalPath =
      target.startsWith('/') && !target.startsWith('//') && !target.includes('\\');
    if (!isLocalPath) {
      sendStatus(res, 400, 'Cible de redirection absente ou extérieure');
      return;
    }
    res.writeHead(302, { Location: target, 'Cache-Control': 'no-store' });
    res.end();
    return;
  }

  sendStatus(res, 404, 'Route de test inconnue');
}

async function handle(
  rootDir: string,
  servedOnce: Set<string>,
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendStatus(res, 405, 'Méthode non autorisée');
    return;
  }
  const rawUrl = req.url ?? '/';
  if (rawUrl.startsWith(TEST_ROUTE_PREFIX)) {
    await handleTestRoute(rootDir, servedOnce, rawUrl, req, res);
    return;
  }
  await serveFile(rootDir, rawUrl, req, res);
}

/** Démarre un serveur HTTP statique sur 127.0.0.1, port choisi par le système, qui sert `rootDir`. */
export async function startFixtureServer(rootDir: string): Promise<FixtureServer> {
  const root = resolve(rootDir);
  const servedOnce = new Set<string>();
  const server = createServer((req, res) => {
    handle(root, servedOnce, req, res).catch(() =>
      sendStatus(res, 500, 'Erreur du serveur de fixtures'),
    );
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/`,
    close: () =>
      new Promise<void>((done, fail) => {
        server.close((error) => (error ? fail(error) : done()));
        server.closeAllConnections();
      }),
  };
}
