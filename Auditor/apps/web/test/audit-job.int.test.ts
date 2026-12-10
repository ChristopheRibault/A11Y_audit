import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  createAxeDetector,
  createDirectoryArtifactStore,
  engine,
  loadRgaaReferential,
  openSqliteAuditRepository,
  type AuditRepository,
  type Detector,
  type RunProgress,
} from '@a11y-auditor/core';
import { connectSharedBrowser, fixtureUrl } from '@a11y-auditor/core/testing';
import { describe, expect, it, onTestFinished } from 'vitest';
import { CANCEL_MESSAGE } from '../src/server/services/drafts.ts';
import { runAudit, type AuditJobDeps } from '../src/server/worker/audit-job.ts';

const referential = loadRgaaReferential('4.1.2');
const AUDIT_ID = '1d2e3f4a-5b6c-4d7e-8f90-a1b2c3d4e5f6';

/** Détecteur qui exécute une action au moment de son passage, sans constat. */
function hook(id: string, action: () => Promise<void> | void): Detector {
  return {
    id,
    version: '1.0.0',
    kind: 'static',
    criteria: [],
    async run() {
      await action();
      return { findings: [], notApplicable: [], warnings: [] };
    },
  };
}

/**
 * Base sur disque avec un brouillon de deux pages de fixtures, déjà passé « en cours » (comme le fait
 * l'application avant de lancer le processus), et dépendances du déroulé avec axe seul.
 */
async function setup(options: { start?: boolean; useAi?: boolean } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'a11y-job-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const repository: AuditRepository = openSqliteAuditRepository(join(dir, 'audits.db'));
  onTestFinished(() => repository.close());
  const urls = [fixtureUrl('site/accueil.html'), fixtureUrl('site/rubrique-1.html')];
  repository.createDraft({
    id: AUDIT_ID,
    name: 'Fixtures',
    plan: { pages: urls.map((url) => ({ url })) },
    useAi: options.useAi ?? false,
    info: { engine, referential },
  });
  if (options.start !== false) repository.startRun(AUDIT_ID, { pid: null });

  const progress: RunProgress[] = [];
  const heartbeats: (RunProgress | undefined)[] = [];
  // Dépôt espionné : avancement et battements de cœur notés.
  const spied: AuditRepository = {
    ...repository,
    heartbeat(auditId, step) {
      heartbeats.push(step);
      if (step !== undefined) progress.push(step);
      repository.heartbeat(auditId, step);
    },
  };
  const launched: number[] = [];
  const engineOptions: { useAi: boolean; pageCount: number }[] = [];
  const extra: Detector[] = [];
  const deps: AuditJobDeps = {
    repository: spied,
    referential,
    engine,
    launchBrowser: async () => {
      launched.push(1);
      return connectSharedBrowser();
    },
    setupEngine(opts) {
      engineOptions.push(opts);
      return { detectors: [createAxeDetector(), ...extra], sampleDetectors: [], ai: () => null };
    },
    artifactsFor: (id) => createDirectoryArtifactStore(join(dir, 'artifacts', id)),
    heartbeatMs: 50,
    waitForRunningMs: 200,
  };
  return { dir, repository, deps, urls, progress, heartbeats, launched, engineOptions, extra };
}

describe('runAudit : déroulé du processus de travail (spec 5.2, §5.2)', () => {
  it('fin normale : résultats enregistrés, à relire, avancement page par page', async () => {
    const { dir, repository, deps, urls, progress, engineOptions } = await setup();
    expect(await runAudit(AUDIT_ID, deps)).toBe('succeeded');
    expect(engineOptions).toEqual([{ useAi: false, pageCount: 2 }]);
    expect(progress).toEqual([
      { position: 1, total: 2, url: urls[0] },
      { position: 2, total: 2, url: urls[1] },
    ]);
    const audit = repository.getAudit(AUDIT_ID);
    expect(audit).toMatchObject({ status: 'review', name: 'Fixtures', ai: null, engine });
    expect(audit?.pages.map((page) => page.audit.ok)).toEqual([true, true]);
    expect(audit?.pages[0]?.audit.ok && audit.pages[0].audit.runs.map((r) => r.detector)).toEqual([
      'axe',
    ]);
    expect(repository.getRun(AUDIT_ID)).toMatchObject({ outcome: 'succeeded', position: 2 });
    expect(existsSync(join(dir, 'artifacts', AUDIT_ID, 'page-1', 'snapshot', 'dom.html'))).toBe(
      true,
    );
  });

  it('IA permise par le brouillon : transmise à la mise en place du moteur', async () => {
    const { deps, engineOptions } = await setup({ useAi: true });
    await runAudit(AUDIT_ID, deps);
    expect(engineOptions).toEqual([{ useAi: true, pageCount: 2 }]);
  });

  it('battement de cœur périodique pendant une page longue', async () => {
    const { deps, heartbeats, extra } = await setup();
    extra.push(hook('lent', () => new Promise((resolve) => setTimeout(resolve, 400))));
    await runAudit(AUDIT_ID, deps);
    // Au moins 2 avancements et plusieurs battements seuls pendant les pages lentes.
    expect(heartbeats.filter((step) => step === undefined).length).toBeGreaterThanOrEqual(4);
  });

  it('navigateur impossible à lancer : interrompu, message qui indique la commande', async () => {
    const { repository, deps } = await setup();
    deps.launchBrowser = () => Promise.reject(new Error("Executable doesn't exist at /x/chrome"));
    expect(await runAudit(AUDIT_ID, deps)).toBe('failed');
    expect(repository.getAudit(AUDIT_ID)?.status).toBe('interrupted');
    expect(repository.getRun(AUDIT_ID)).toMatchObject({
      outcome: 'failed',
      message:
        "Navigateur impossible à lancer : Executable doesn't exist at /x/chrome (installer Chromium : pnpm setup:browsers).",
    });
  });

  it('moteur impossible à préparer (configuration de l’IA) : interrompu, message, aucun navigateur', async () => {
    const { repository, deps, launched } = await setup();
    deps.setupEngine = () => {
      throw new Error('A11Y_LLM_BASE_URL manquante');
    };
    expect(await runAudit(AUDIT_ID, deps)).toBe('failed');
    expect(repository.getRun(AUDIT_ID)?.message).toBe(
      'Moteur impossible à préparer : A11Y_LLM_BASE_URL manquante',
    );
    expect(launched).toEqual([]);
  });

  it('arrêt demandé pendant la première page : interrompu, lancement « arrêté », aucun résultat', async () => {
    const { repository, deps, extra } = await setup();
    const controller = new AbortController();
    deps.signal = controller.signal;
    extra.push(hook('arret', () => controller.abort()));
    expect(await runAudit(AUDIT_ID, deps)).toBe('cancelled');
    expect(repository.getAudit(AUDIT_ID)).toMatchObject({ status: 'interrupted', pages: [] });
    expect(repository.getRun(AUDIT_ID)).toMatchObject({
      outcome: 'cancelled',
      message: CANCEL_MESSAGE,
    });
  });

  it('arrêt enregistré par l’application pendant une page : le processus s’arrête sans erreur', async () => {
    const { repository, deps, extra } = await setup();
    const controller = new AbortController();
    deps.signal = controller.signal;
    extra.push(
      hook('arret-par-l-application', () => {
        repository.failRun(AUDIT_ID, { message: CANCEL_MESSAGE, cancelled: true });
        controller.abort();
      }),
    );
    expect(await runAudit(AUDIT_ID, deps)).toBe('cancelled');
    expect(repository.getRun(AUDIT_ID)).toMatchObject({
      outcome: 'cancelled',
      message: CANCEL_MESSAGE,
    });
  });

  it('arrêt enregistré par l’application sans signal reçu : arrêt à la page suivante', async () => {
    const { repository, deps, extra } = await setup();
    extra.push(
      hook('arret-sans-signal', () => {
        if (repository.getAudit(AUDIT_ID)?.status === 'running') {
          repository.failRun(AUDIT_ID, { message: CANCEL_MESSAGE, cancelled: true });
        }
      }),
    );
    expect(await runAudit(AUDIT_ID, deps)).toBe('cancelled');
    expect(repository.getAudit(AUDIT_ID)).toMatchObject({ status: 'interrupted', pages: [] });
  });

  it('audit qui n’est pas en cours (brouillon) : rien de lancé', async () => {
    const { repository, deps, launched } = await setup({ start: false });
    expect(await runAudit(AUDIT_ID, deps)).toBe('skipped');
    expect(launched).toEqual([]);
    expect(repository.getAudit(AUDIT_ID)?.status).toBe('draft');
  });

  it('audit passé « en cours » peu après le démarrage du processus : attendu, puis lancé', async () => {
    const { repository, deps } = await setup({ start: false });
    deps.waitForRunningMs = 2_000;
    setTimeout(() => repository.startRun(AUDIT_ID, { pid: null }), 100);
    expect(await runAudit(AUDIT_ID, deps)).toBe('succeeded');
  });

  it('audit inconnu : rien de lancé', async () => {
    const { deps, launched } = await setup({ start: false });
    expect(await runAudit('7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d', deps)).toBe('skipped');
    expect(launched).toEqual([]);
  });
});
