import { setTimeout as delay } from 'node:timers/promises';
import {
  AuditStateError,
  auditSample,
  createAuditContext,
  type ArtifactStore,
  type AuditRepository,
  type Detector,
  type ReportAi,
  type RgaaReferential,
  type SampleAudit,
  type SampleDetector,
  type StoredAudit,
} from '@a11y-auditor/core';
import type { Browser } from 'playwright';
import { CANCEL_MESSAGE } from '../services/drafts.ts';

/** Moteur d'un audit : détecteurs selon que l'IA est permise, bloc IA du rapport lu à la fin. */
export interface AuditEngine {
  detectors: Detector[];
  sampleDetectors: SampleDetector[];
  ai: () => ReportAi | null;
}

export interface AuditJobDeps {
  repository: AuditRepository;
  referential: RgaaReferential;
  engine: { name: string; version: string };
  /** Navigateur à soi : fermé par `runAudit` dans tous les cas. */
  launchBrowser(): Promise<Browser>;
  /** Détecteurs (standard en production) ; peut échouer (configuration de l'IA invalide). */
  setupEngine(options: { useAi: boolean; pageCount: number }): AuditEngine;
  /** Entrepôt des preuves de l'audit (`<dataDir>/artifacts/<id>`). */
  artifactsFor(auditId: string): ArtifactStore;
  /** Battement de cœur périodique, en millisecondes. Défaut : 15 000. */
  heartbeatMs?: number;
  /** Attente du passage « en cours » par l'application, en millisecondes. Défaut : 5 000. */
  waitForRunningMs?: number;
  /** Arrêt demandé (signal `SIGTERM` du processus). */
  signal?: AbortSignal;
}

/** `skipped` : l'audit n'est pas (ou plus) en cours ; rien n'a été lancé. */
export type AuditJobOutcome = 'succeeded' | 'failed' | 'cancelled' | 'skipped';

const DEFAULT_HEARTBEAT_MS = 15_000;
const DEFAULT_WAIT_FOR_RUNNING_MS = 5_000;
/** Intervalle de relecture de l'état pendant l'attente du passage « en cours ». */
const POLL_MS = 50;

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** Arrêt demandé : interrompt l'audit en cours d'échantillon. */
class CancelledError extends Error {
  constructor() {
    super(CANCEL_MESSAGE);
    this.name = 'CancelledError';
  }
}

/**
 * Audit « en cours » : l'application lance le processus avant de passer l'audit « en cours » ; on
 * l'attend un peu. `null` : audit inconnu, ou pas « en cours » à l'échéance.
 */
async function waitForRunning(
  repository: AuditRepository,
  auditId: string,
  timeoutMs: number,
): Promise<StoredAudit | null> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const audit = repository.getAudit(auditId);
    if (audit === null) return null;
    if (audit.status === 'running') return audit;
    if (Date.now() >= deadline) return null;
    await delay(POLL_MS); // NOSONAR : relecture périodique voulue
  }
}

/** Échantillon audité ; arrêt demandé : `CancelledError` sans attendre la fin de la page en cours. */
async function auditWithCancel(
  run: () => Promise<SampleAudit>,
  signal: AbortSignal | undefined,
): Promise<SampleAudit> {
  const throwIfCancelled = () => {
    if (signal?.aborted === true) throw new CancelledError();
  };
  throwIfCancelled();
  const audit = run();
  if (signal === undefined) return audit;
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_, reject) => {
    onAbort = () => {
      reject(new CancelledError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
  // L'audit abandonné finit en échec quand le navigateur est fermé : erreur ignorée.
  audit.catch(() => undefined);
  try {
    const result = await Promise.race([audit, aborted]);
    throwIfCancelled();
    return result;
  } finally {
    if (onAbort !== undefined) signal.removeEventListener('abort', onAbort);
  }
}

/** Enregistre l'arrêt, sauf s'il l'est déjà (l'application l'écrit avant d'envoyer le signal). */
function stopped(repository: AuditRepository, auditId: string): void {
  try {
    repository.failRun(auditId, { message: CANCEL_MESSAGE, cancelled: true });
  } catch (error) {
    if (!(error instanceof AuditStateError)) throw error;
  }
}

/** Déroulé du processus de travail (spec 5.2, §5.2) : moteur, avancement, résultats ou échec. */
export async function runAudit(auditId: string, deps: AuditJobDeps): Promise<AuditJobOutcome> {
  const { repository } = deps;
  const audit = await waitForRunning(
    repository,
    auditId,
    deps.waitForRunningMs ?? DEFAULT_WAIT_FOR_RUNNING_MS,
  );
  if (audit === null) return 'skipped';
  const fail = (message: string): AuditJobOutcome => {
    repository.failRun(auditId, { message });
    return 'failed';
  };

  let engine: AuditEngine;
  try {
    engine = deps.setupEngine({ useAi: audit.useAi, pageCount: audit.plan.pages.length });
  } catch (error) {
    return fail(`Moteur impossible à préparer : ${messageOf(error)}`);
  }
  let browser: Browser;
  try {
    browser = await deps.launchBrowser();
  } catch (error) {
    return fail(
      `Navigateur impossible à lancer : ${messageOf(error)} (installer Chromium : pnpm setup:browsers).`,
    );
  }

  // Battement de cœur périodique : une page peut durer plusieurs minutes (détecteurs IA).
  const heartbeat = setInterval(() => {
    try {
      repository.heartbeat(auditId);
    } catch {
      // Audit plus « en cours » (expiré entre-temps) : la fin le dira.
    }
  }, deps.heartbeatMs ?? DEFAULT_HEARTBEAT_MS);
  const artifacts = deps.artifactsFor(auditId);
  try {
    const context = await createAuditContext(browser);
    const result = await auditWithCancel(
      () =>
        auditSample(context, audit.plan, {
          detectors: engine.detectors,
          sampleDetectors: engine.sampleDetectors,
          referential: deps.referential,
          artifacts,
          // Audit plus « en cours » (arrêt enregistré par l'application) : `AuditStateError`.
          onPage(position, total, planned) {
            repository.heartbeat(auditId, { position, total, url: planned.url });
          },
        }),
      deps.signal,
    );
    await repository.completeRun(auditId, {
      audit: result,
      info: { engine: deps.engine, referential: deps.referential, ai: engine.ai() },
      artifacts,
    });
    return 'succeeded';
  } catch (error) {
    // Arrêt par signal, ou audit plus « en cours » (arrêt déjà enregistré par l'application).
    if (error instanceof CancelledError || error instanceof AuditStateError) {
      stopped(repository, auditId);
      return 'cancelled';
    }
    return fail(`Échec de l’audit : ${messageOf(error)}`);
  } finally {
    clearInterval(heartbeat);
    await browser.close().catch(() => undefined);
  }
}
