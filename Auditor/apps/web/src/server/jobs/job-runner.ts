import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

/**
 * Port d'exécution des audits (architecture, §8 ; spec 5.2, §5.1) : en local, un processus de travail
 * par audit lancé ; en mode serveur, une file de tâches.
 */
export interface JobRunner {
  /** Lance le moteur sur l'audit, sans attendre la fin ; rend l'identifiant du processus. */
  start(auditId: string): { pid: number | null };
  /** Demande l'arrêt ; `false` si le processus n'existe plus (rien n'a été envoyé). */
  cancel(pid: number): boolean;
}

export interface ProcessJobRunnerOptions {
  /** Script du processus de travail (défaut : `src/worker/run-audit.ts` de l'application). */
  script?: string;
  /** Dossier des journaux du processus (`<dataDir>/logs`). */
  logDir: string;
  /** Environnement transmis (défaut : celui de l'application). */
  env?: NodeJS.ProcessEnv;
}

/** Script du processus de travail, relatif au dossier de l'application (où `next start` est lancé). */
const DEFAULT_SCRIPT = join('src', 'worker', 'run-audit.ts');

/** Journal du lancement : `<logDir>/<id>-<n>.log`, `n` = numéro du lancement de cet audit sur ce poste. */
function logFileFor(logDir: string, auditId: string): string {
  mkdirSync(logDir, { recursive: true });
  const previous = readdirSync(logDir).filter((name) => name.startsWith(`${auditId}-`)).length;
  return join(logDir, `${auditId}-${previous + 1}.log`);
}

/** Processus Node détaché, lancé sans shell ; sorties dans `<logDir>/<id>-<n>.log`. */
export function createProcessJobRunner(options: ProcessJobRunnerOptions): JobRunner {
  return {
    start(auditId) {
      const log = openSync(logFileFor(options.logDir, auditId), 'a');
      try {
        // Arguments en tableau, jamais de shell ; détaché : survit à la requête qui l'a lancé.
        const child = spawn(
          process.execPath,
          [resolve(process.cwd(), options.script ?? DEFAULT_SCRIPT), auditId],
          { detached: true, stdio: ['ignore', log, log], env: options.env ?? process.env },
        );
        child.unref();
        return { pid: child.pid ?? null };
      } finally {
        closeSync(log);
      }
    },
    cancel(pid) {
      try {
        process.kill(pid, 'SIGTERM');
        return true;
      } catch (error) {
        // Processus disparu : rien à arrêter.
        if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
        throw error;
      }
    },
  };
}
