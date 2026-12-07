import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startFixtureServer, type FixtureServer } from './fixture-server.ts';

const FIXTURES_DIR = fileURLToPath(new URL('../../../../../fixtures/pages/', import.meta.url));

interface RawResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** Requête HTTP brute : le chemin est envoyé tel quel (fetch normaliserait `..`, ce qui masquerait une traversée). */
function rawRequest(baseUrl: string, path: string, method = 'GET'): Promise<RawResponse> {
  const { hostname, port } = new URL(baseUrl);
  return new Promise((resolve, reject) => {
    const req = request({ hostname, port, path, method }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk: string) => (body += chunk));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

describe('serveur de fixtures', () => {
  let server: FixtureServer;

  beforeAll(async () => {
    server = await startFixtureServer(FIXTURES_DIR);
  });

  afterAll(async () => {
    await server.close();
  });

  it('écoute sur 127.0.0.1, sur un port choisi par le système', () => {
    const url = new URL(server.baseUrl);
    expect(url.protocol).toBe('http:');
    expect(url.hostname).toBe('127.0.0.1');
    expect(Number(url.port)).toBeGreaterThan(0);
    expect(server.baseUrl.endsWith('/')).toBe(true);
  });

  it.each([
    ['/harness/title.html', 'text/html; charset=utf-8'],
    ['/harness/assets/style.css', 'text/css; charset=utf-8'],
    ['/harness/assets/icon.svg', 'image/svg+xml'],
    ['/harness/assets/file.xyz', 'application/octet-stream'],
  ])('sert %s avec le type %s', async (path, contentType) => {
    const res = await rawRequest(server.baseUrl, path);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe(contentType);
  });

  it('décode le chemin demandé : nom de fichier avec espaces et accent', async () => {
    const res = await rawRequest(
      server.baseUrl,
      '/harness/assets/espace%20et%20accent%20%C3%A9.xyz',
    );
    expect(res.status).toBe(200);
    expect(res.body).toBe('nom de fichier avec espaces et accent\n');
  });

  it('sert le contenu en UTF-8 sans l’altérer', async () => {
    const res = await rawRequest(server.baseUrl, '/harness/title.html');
    expect(res.body).toContain('<title>Page de test — accentuée : éàç</title>');
  });

  it('interdit la mise en cache', async () => {
    const res = await rawRequest(server.baseUrl, '/harness/title.html');
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('répond à HEAD sans corps', async () => {
    const res = await rawRequest(server.baseUrl, '/harness/title.html', 'HEAD');
    expect(res.status).toBe(200);
    expect(res.body).toBe('');
  });

  it.each(['/harness/absent.html', '/absent/', '/harness/', '/harness', '/'])(
    'répond 404 pour %s (absent ou dossier, pas de liste des fichiers)',
    async (path) => {
      const res = await rawRequest(server.baseUrl, path);
      expect(res.status).toBe(404);
    },
  );

  it.each([
    '/../package.json',
    '/../../package.json',
    '/harness/../../../package.json',
    '/%2e%2e/%2e%2e/package.json',
    '/harness/..%2f..%2f..%2fpackage.json',
    '/..%5c..%5cpackage.json',
  ])('refuse la traversée de dossier : %s', async (path) => {
    const res = await rawRequest(server.baseUrl, path);
    expect(res.status).toBe(404);
    expect(res.body).not.toContain('a11y-auditor');
  });

  it.each(['POST', 'PUT', 'DELETE'])('répond 405 à %s', async (method) => {
    const res = await rawRequest(server.baseUrl, '/harness/title.html', method);
    expect(res.status).toBe(405);
  });

  it('s’arrête : plus aucune connexion acceptée après close', async () => {
    const other = await startFixtureServer(FIXTURES_DIR);
    await other.close();
    await expect(rawRequest(other.baseUrl, '/harness/title.html')).rejects.toThrow();
  });
});
