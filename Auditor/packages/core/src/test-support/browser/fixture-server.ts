import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, resolve, sep } from 'node:path';

/** Types servis : on n'en ajoute un qu'avec une fixture et un test qui l'exigent. */
const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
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

async function handle(rootDir: string, req: IncomingMessage, res: ServerResponse): Promise<void> {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    sendStatus(res, 405, 'Méthode non autorisée');
    return;
  }
  const filePath = resolveInside(rootDir, req.url ?? '/');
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

/** Démarre un serveur HTTP statique sur 127.0.0.1, port choisi par le système, qui sert `rootDir`. */
export async function startFixtureServer(rootDir: string): Promise<FixtureServer> {
  const root = resolve(rootDir);
  const server = createServer((req, res) => {
    handle(root, req, res).catch(() => sendStatus(res, 500, 'Erreur du serveur de fixtures'));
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
