import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { z } from 'zod';
import type { NuRawResults } from './convert.ts';

export interface RunNuHtmlOptions {
  /** Commande Java. Défaut : `java`. */
  javaPath?: string;
  /** Délai maximal, en millisecondes ; le processus est tué au-delà. Défaut : 50 000. */
  timeoutMs?: number;
}

const require = createRequire(import.meta.url);
const vnuPackagePath = require.resolve('vnu-jar/package.json');

/** Version du paquet `vnu-jar` installé. */
export const VNU_VERSION = (require(vnuPackagePath) as { version: string }).version;

/** Chemin de `vnu.jar` fourni par le paquet `vnu-jar` (son script d'installation n'est pas exécuté). */
export const VNU_JAR_PATH = join(dirname(vnuPackagePath), 'build', 'dist', 'vnu.jar');

/** Délai par défaut : sous les 60 s de l'orchestrateur, qui ne peut pas arrêter un détecteur. */
const DEFAULT_TIMEOUT_MS = 50_000;

const JAVA_MISSING =
  'Java introuvable : le Nu Html Checker demande Java 11 ou plus (commande java).';

/** Forme minimale attendue de la sortie JSON ; les autres champs sont conservés tels quels. */
const nuOutputSchema = z.looseObject({
  version: z.string().optional(),
  messages: z.array(z.looseObject({ type: z.string(), message: z.string() })),
});

/** Sortie JSON lue, ou l'erreur à renvoyer (sortie absente, tronquée ou d'une autre forme). */
function parseOutput(stdout: string, stderr: string, code: number | null): NuRawResults | Error {
  try {
    return nuOutputSchema.parse(JSON.parse(stdout)) as NuRawResults;
  } catch {
    const detail = stderr.trim().slice(0, 500);
    return new Error(`Sortie du Nu Html Checker illisible (code ${String(code)}) : ${detail}`);
  }
}

/**
 * Valide un document HTML avec le Nu Html Checker local : `java -jar vnu.jar --format json --stdout -`,
 * document sur l'entrée standard (UTF-8). Aucun fichier temporaire, aucun accès réseau. Le code de sortie
 * du validateur (1 quand il trouve des erreurs) n'est pas un échec : seule la sortie JSON compte.
 */
export function runNuHtml(html: string, options: RunNuHtmlOptions = {}): Promise<NuRawResults> {
  const { javaPath = 'java', timeoutMs = DEFAULT_TIMEOUT_MS } = options;
  return new Promise((resolve, reject) => {
    const child = spawn(javaPath, ['-jar', VNU_JAR_PATH, '--format', 'json', '--stdout', '-']);
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let settled = false;
    const settle = (done: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      done();
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      const delay = timeoutMs.toLocaleString('fr-FR');
      settle(() => {
        reject(new Error(`Délai dépassé : ${delay} ms (Nu Html Checker).`));
      });
    }, timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => stdout.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => stderr.push(chunk));
    child.on('error', (error: NodeJS.ErrnoException) => {
      settle(() => {
        reject(error.code === 'ENOENT' ? new Error(JAVA_MISSING) : error);
      });
    });
    child.on('close', (code) => {
      settle(() => {
        const out = Buffer.concat(stdout).toString('utf8');
        const parsed = parseOutput(out, Buffer.concat(stderr).toString('utf8'), code);
        if (parsed instanceof Error) reject(parsed);
        else resolve(parsed);
      });
    });
    // Processus mort avant d'avoir tout lu (Java absent, délai) : l'erreur d'écriture est sans objet.
    child.stdin.on('error', () => undefined);
    child.stdin.end(html, 'utf8');
  });
}
