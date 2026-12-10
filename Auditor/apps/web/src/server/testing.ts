// Outils des tests unitaires de la couche de services : jamais utilisés en production.
import { loadRgaaReferential, type AuditRepository } from '@a11y-auditor/core/store';
import type { ServiceContext } from './context.ts';
import type { JobRunner } from './jobs/job-runner.ts';

export interface FakeJobRunner extends JobRunner {
  started: string[];
  cancelled: number[];
  /** Prochain `start` en échec (message), une fois. */
  failNextStart(message: string): void;
  /** Processus encore vivants (défaut : tous) ; un `cancel` d'un autre rend `false`. */
  alive: Set<number>;
}

/** Exécuteur factice : note les lancements et les arrêts, pids 1000, 1001… */
export function createFakeJobRunner(): FakeJobRunner {
  let nextPid = 1000;
  let failure: string | null = null;
  const runner: FakeJobRunner = {
    started: [],
    cancelled: [],
    alive: new Set(),
    failNextStart(message) {
      failure = message;
    },
    start(auditId) {
      if (failure !== null) {
        const message = failure;
        failure = null;
        throw new Error(message);
      }
      runner.started.push(auditId);
      const pid = nextPid++;
      runner.alive.add(pid);
      return { pid };
    },
    cancel(pid) {
      if (!runner.alive.has(pid)) return false;
      runner.cancelled.push(pid);
      return true;
    },
  };
  return runner;
}

/** Contexte des services sur un dépôt donné : Paris, identifiants prévisibles, IA non configurée. */
export function testContext(
  repository: AuditRepository,
  overrides: Partial<ServiceContext> = {},
): ServiceContext & { jobRunner: FakeJobRunner } {
  let next = 0;
  const jobRunner = createFakeJobRunner();
  return {
    repository,
    referential: loadRgaaReferential('4.1.2'),
    timeZone: 'Europe/Paris',
    engine: { name: '@a11y-auditor/core', version: '0.0.0' },
    newId: () => `00000000-0000-4000-8000-${String(++next).padStart(12, '0')}`,
    aiAvailable: false,
    ...overrides,
    jobRunner: (overrides.jobRunner as FakeJobRunner | undefined) ?? jobRunner,
  };
}
