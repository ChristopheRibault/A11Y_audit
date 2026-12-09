import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { onTestFinished } from 'vitest';

/** Requête reçue par le serveur factice. */
export interface RecordedRequest {
  method: string;
  /** Chemin et chaîne de requête. */
  url: string;
  headers: IncomingHttpHeaders;
  /** Corps décodé en JSON (`null` si vide ou illisible). */
  body: unknown;
}

/** Réponse à rendre : statut, en-têtes, corps JSON ; `delayMs` retarde l'envoi. */
export interface FakeResponse {
  status?: number;
  headers?: Record<string, string>;
  body?: unknown;
  delayMs?: number;
}

export interface FakeHttpServer {
  /** `http://127.0.0.1:<port>`. */
  url: string;
  requests: RecordedRequest[];
}

/**
 * Serveur HTTP local qui imite une API de fournisseur LLM : chaque requête reçoit la réponse
 * suivante de la liste (la dernière est répétée). Fermé à la fin du test. Jamais de réseau réel.
 */
export async function useFakeHttpServer(responses: FakeResponse[]): Promise<FakeHttpServer> {
  const requests: RecordedRequest[] = [];
  const pending = new Set<ServerResponse>();
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const body = parseJson(Buffer.concat(chunks).toString('utf8'));
      requests.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
      const reply = responses[Math.min(requests.length - 1, responses.length - 1)] ?? {};
      pending.add(res);
      setTimeout(() => {
        pending.delete(res);
        if (res.destroyed) return;
        res.writeHead(reply.status ?? 200, {
          'content-type': 'application/json',
          ...reply.headers,
        });
        res.end(reply.body === undefined ? '' : JSON.stringify(reply.body));
      }, reply.delayMs ?? 0);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  onTestFinished(
    () =>
      new Promise<void>((resolve) => {
        for (const res of pending) res.destroy();
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  );
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests };
}

/** Corps JSON décodé ; `null` si vide ou illisible. */
function parseJson(raw: string): unknown {
  if (raw === '') return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Adresse locale sur laquelle rien n'écoute (connexion refusée). */
export async function closedPortUrl(): Promise<string> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  await new Promise<void>((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
  return `http://127.0.0.1:${port}`;
}
