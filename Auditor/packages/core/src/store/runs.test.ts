import { describe, expect, it, onTestFinished } from 'vitest';
import { createMemoryArtifactStore } from '../artifacts/index.ts';
import { loadRgaaReferential } from '../referential/index.ts';
import { buildSampleJsonReport } from '../report/index.ts';
import type { AuditPlan } from '../sample/index.ts';
import { reportInfoFixture, sampleAuditFixture } from './sample-audit.fixture.ts';
import {
  AuditExistsError,
  AuditStateError,
  RUN_STALE_AFTER_MS,
  RunInProgressError,
  UnknownAuditError,
  openSqliteAuditRepository,
  type AuditRepository,
  type DraftInput,
  type StoredAudit,
} from './index.ts';

const referential = loadRgaaReferential('4.1.2');
const info = reportInfoFixture(referential);

const DRAFT_ID = '1d2e3f4a-5b6c-4d7e-8f90-a1b2c3d4e5f6';
const OTHER_ID = '7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d';
const CLI_ID = '6f1c3b9e-1d2a-4c55-9a0e-1f2e3d4c5b6a';
const NOW = '2026-12-10T12:00:00.000Z';

/** Plan de la fixture d'audit de la 4.3 (trois pages, dont une non auditable). */
const fixturePlan = (): AuditPlan => sampleAuditFixture(referential).plan;

/** Base en mémoire avec une horloge réglable (millisecondes ajoutées à NOW). */
function setup() {
  let current = new Date(NOW);
  const repository: AuditRepository = openSqliteAuditRepository(':memory:', {
    now: () => current,
  });
  onTestFinished(() => repository.close());
  const advance = (ms: number) => void (current = new Date(current.getTime() + ms));
  const at = () => current.toISOString();
  const draft = (overrides: Partial<DraftInput> = {}) =>
    repository.createDraft({
      id: DRAFT_ID,
      name: 'Médiathèque des Tilleuls',
      auditor: 'Camille',
      plan: fixturePlan(),
      useAi: true,
      info,
      ...overrides,
    });
  const cliAudit = () =>
    repository.saveAudit({
      id: CLI_ID,
      name: 'Par la CLI',
      audit: sampleAuditFixture(referential),
      info,
      artifacts: createMemoryArtifactStore(),
    });
  return { repository, advance, at, draft, cliAudit };
}

function stored(repository: AuditRepository, id = DRAFT_ID): StoredAudit {
  const audit = repository.getAudit(id);
  if (audit === null) throw new Error(`audit ${id} absent`);
  return audit;
}

describe('brouillon : createDraft (spec 5.2, §4.2)', () => {
  it('résumé : état brouillon, pages prévues, aucun résultat', () => {
    const { draft, repository } = setup();
    const expected = {
      id: DRAFT_ID,
      name: 'Médiathèque des Tilleuls',
      auditor: 'Camille',
      createdAt: NOW,
      status: 'draft',
      rgaaVersion: '4.1.2',
      pageCount: 3,
      auditedPages: 0,
      failedPages: 0,
      verdictCount: 0,
      decidedCount: 0,
    };
    expect(draft()).toEqual(expected);
    expect(repository.listAudits()).toEqual([expected]);
  });

  it('audit relu : plan, IA permise, aucune page, échantillon entièrement « non évalué »', () => {
    const { draft, repository } = setup();
    draft({ useAi: false });
    const audit = stored(repository);
    expect(audit).toMatchObject({
      status: 'draft',
      auditor: 'Camille',
      plan: fixturePlan(),
      useAi: false,
      pages: [],
      engine: info.engine,
      ai: null,
      warnings: [],
    });
    expect(audit.aggregation.summary.non_evalue).toBe(106);
  });

  it('auditeur facultatif ; identifiant déjà pris : AuditExistsError', async () => {
    const { draft, cliAudit, repository } = setup();
    draft({ auditor: undefined });
    expect(stored(repository).auditor).toBeNull();
    expect(() => draft()).toThrow(AuditExistsError);
    await cliAudit();
    expect(() => draft({ id: CLI_ID })).toThrow(AuditExistsError);
  });
});

describe('brouillon : updateDraft, deleteDraft', () => {
  it('modification : nom, auditeur, plan, IA', () => {
    const { draft, repository } = setup();
    draft();
    const plan: AuditPlan = { pages: [{ url: 'https://exemple.fr/a-propos', label: 'À propos' }] };
    const summary = repository.updateDraft(DRAFT_ID, {
      name: 'Nouveau nom',
      plan,
      useAi: false,
    });
    expect(summary).toMatchObject({ name: 'Nouveau nom', auditor: null, pageCount: 1 });
    expect(stored(repository)).toMatchObject({ plan, useAi: false, status: 'draft' });
  });

  it('suppression d’un brouillon', () => {
    const { draft, repository } = setup();
    draft();
    repository.deleteDraft(DRAFT_ID);
    expect(repository.getAudit(DRAFT_ID)).toBeNull();
    expect(repository.listAudits()).toEqual([]);
  });

  it('audit inconnu : UnknownAuditError', () => {
    const { repository } = setup();
    const update = { name: 'x', plan: fixturePlan(), useAi: true };
    expect(() => repository.updateDraft(DRAFT_ID, update)).toThrow(UnknownAuditError);
    expect(() => repository.deleteDraft(DRAFT_ID)).toThrow(UnknownAuditError);
  });

  it('audit de la CLI (à relire) : ni modifiable ni supprimable', async () => {
    const { cliAudit, repository } = setup();
    await cliAudit();
    const update = { name: 'x', plan: fixturePlan(), useAi: true };
    expect(() => repository.updateDraft(CLI_ID, update)).toThrow(AuditStateError);
    expect(() => repository.deleteDraft(CLI_ID)).toThrow(AuditStateError);
    expect(stored(repository, CLI_ID).status).toBe('review');
  });

  it('en cours : ni modifiable ni supprimable ; interrompu : modifiable, pas supprimable', () => {
    const { draft, repository } = setup();
    draft();
    repository.startRun(DRAFT_ID, { pid: 1234 });
    const update = { name: 'x', plan: fixturePlan(), useAi: true };
    expect(() => repository.updateDraft(DRAFT_ID, update)).toThrow(AuditStateError);
    expect(() => repository.deleteDraft(DRAFT_ID)).toThrow(AuditStateError);
    repository.failRun(DRAFT_ID, { message: 'Échec' });
    expect(repository.updateDraft(DRAFT_ID, update).name).toBe('x');
    expect(stored(repository).status).toBe('interrupted');
    expect(() => repository.deleteDraft(DRAFT_ID)).toThrow(AuditStateError);
  });
});

describe('lancement : startRun, heartbeat, getRun (spec 5.2, §4.2)', () => {
  it('brouillon → en cours ; premier lancement', () => {
    const { draft, repository } = setup();
    draft();
    expect(repository.getRun(DRAFT_ID)).toBeNull();
    const run = repository.startRun(DRAFT_ID, { pid: 4321 });
    const expected = {
      auditId: DRAFT_ID,
      number: 1,
      startedAt: NOW,
      finishedAt: null,
      pid: 4321,
      heartbeatAt: NOW,
      position: 0,
      total: 3,
      url: null,
      outcome: 'running',
      message: null,
    };
    expect(run).toEqual(expected);
    expect(repository.getRun(DRAFT_ID)).toEqual(expected);
    expect(stored(repository).status).toBe('running');
    expect(repository.listAudits()[0]?.status).toBe('running');
  });

  it('avancement : page en cours et battement de cœur ; battement seul', () => {
    const { draft, repository, advance, at } = setup();
    draft();
    repository.startRun(DRAFT_ID, { pid: null });
    advance(5_000);
    repository.heartbeat(DRAFT_ID, { position: 2, total: 3, url: 'https://exemple.fr/absente' });
    expect(repository.getRun(DRAFT_ID)).toMatchObject({
      pid: null,
      position: 2,
      total: 3,
      url: 'https://exemple.fr/absente',
      heartbeatAt: at(),
    });
    advance(15_000);
    repository.heartbeat(DRAFT_ID);
    expect(repository.getRun(DRAFT_ID)).toMatchObject({ position: 2, heartbeatAt: at() });
  });

  it('un seul audit en cours à la fois : RunInProgressError', () => {
    const { draft, repository } = setup();
    draft();
    draft({ id: OTHER_ID, name: 'Autre' });
    repository.startRun(DRAFT_ID, { pid: 1 });
    expect(() => repository.startRun(OTHER_ID, { pid: 2 })).toThrow(RunInProgressError);
    try {
      repository.startRun(OTHER_ID, { pid: 2 });
    } catch (error) {
      expect(error).toMatchObject({ runningAuditId: DRAFT_ID });
    }
    expect(stored(repository, OTHER_ID).status).toBe('draft');
  });

  it('lancements refusés : déjà en cours, à relire, inconnu', async () => {
    const { draft, cliAudit, repository } = setup();
    draft();
    repository.startRun(DRAFT_ID, { pid: 1 });
    expect(() => repository.startRun(DRAFT_ID, { pid: 1 })).toThrow(AuditStateError);
    repository.failRun(DRAFT_ID, { message: 'x' });
    await cliAudit();
    expect(() => repository.startRun(CLI_ID, { pid: 1 })).toThrow(AuditStateError);
    expect(() => repository.startRun(OTHER_ID, { pid: 1 })).toThrow(UnknownAuditError);
  });

  it('battement hors lancement en cours : AuditStateError', () => {
    const { draft, repository } = setup();
    draft();
    expect(() => repository.heartbeat(DRAFT_ID)).toThrow(AuditStateError);
  });
});

describe('fin d’un lancement : completeRun, failRun', () => {
  it('fin normale : résultats identiques à saveAudit, état à relire, lancement réussi', async () => {
    const { draft, repository, advance, at } = setup();
    draft();
    repository.startRun(DRAFT_ID, { pid: 1 });
    advance(60_000);
    const artifacts = createMemoryArtifactStore();
    const original = sampleAuditFixture(referential);
    const summary = await repository.completeRun(DRAFT_ID, { audit: original, info, artifacts });
    expect(summary).toMatchObject({
      status: 'review',
      name: 'Médiathèque des Tilleuls',
      auditor: 'Camille',
      createdAt: NOW,
      pageCount: 3,
      auditedPages: 2,
      failedPages: 1,
      verdictCount: 212,
    });
    const audit = stored(repository);
    expect(buildSampleJsonReport(audit, info)).toStrictEqual(buildSampleJsonReport(original, info));
    expect(audit).toMatchObject({ ai: info.ai, useAi: true });
    expect(await artifacts.get('page-1/snapshot/dom.html')).toBeDefined();
    expect(repository.getRun(DRAFT_ID)).toMatchObject({
      outcome: 'succeeded',
      finishedAt: at(),
      message: null,
    });
  });

  it('échec : interrompu, message ; arrêt demandé : lancement « cancelled »', () => {
    const { draft, repository, advance, at } = setup();
    draft();
    repository.startRun(DRAFT_ID, { pid: 1 });
    advance(1_000);
    repository.failRun(DRAFT_ID, { message: 'Chromium introuvable' });
    expect(stored(repository)).toMatchObject({ status: 'interrupted', pages: [] });
    expect(repository.getRun(DRAFT_ID)).toMatchObject({
      outcome: 'failed',
      message: 'Chromium introuvable',
      finishedAt: at(),
    });
    const second = repository.startRun(DRAFT_ID, { pid: 2 });
    expect(second).toMatchObject({ number: 2, outcome: 'running', position: 0, message: null });
    repository.failRun(DRAFT_ID, { message: 'Arrêté', cancelled: true });
    expect(repository.getRun(DRAFT_ID)).toMatchObject({ number: 2, outcome: 'cancelled' });
  });

  it('fin hors lancement en cours : AuditStateError, rien d’écrit', async () => {
    const { draft, repository } = setup();
    draft();
    const artifacts = createMemoryArtifactStore();
    await expect(
      repository.completeRun(DRAFT_ID, {
        audit: sampleAuditFixture(referential),
        info,
        artifacts,
      }),
    ).rejects.toThrow(AuditStateError);
    await expect(artifacts.get('page-1/snapshot/dom.html')).rejects.toThrow();
    expect(() => repository.failRun(DRAFT_ID, { message: 'x' })).toThrow(AuditStateError);
    expect(stored(repository).status).toBe('draft');
  });
});

describe('lancement sans nouvelles : expireStaleRuns (spec 5.2, §5.3)', () => {
  it('interrompu au-delà de 2 minutes sans battement de cœur, pas avant', () => {
    const { draft, repository, advance, at } = setup();
    draft();
    repository.startRun(DRAFT_ID, { pid: 1 });
    expect(RUN_STALE_AFTER_MS).toBe(120_000);
    advance(RUN_STALE_AFTER_MS);
    expect(repository.expireStaleRuns()).toEqual([]);
    expect(stored(repository).status).toBe('running');
    advance(1);
    expect(repository.expireStaleRuns()).toEqual([DRAFT_ID]);
    expect(stored(repository).status).toBe('interrupted');
    expect(repository.getRun(DRAFT_ID)).toMatchObject({
      outcome: 'failed',
      finishedAt: at(),
      message: 'Le processus de l’audit s’est arrêté sans prévenir.',
    });
    expect(repository.expireStaleRuns()).toEqual([]);
  });

  it('un battement de cœur repousse l’échéance', () => {
    const { draft, repository, advance } = setup();
    draft();
    repository.startRun(DRAFT_ID, { pid: 1 });
    advance(100_000);
    repository.heartbeat(DRAFT_ID);
    advance(100_000);
    expect(repository.expireStaleRuns()).toEqual([]);
  });
});

describe('audits de la CLI (saveAudit) en version 2', () => {
  it('auditeur facultatif ; IA permise si elle a été utilisée', async () => {
    const { repository } = setup();
    await repository.saveAudit({
      id: CLI_ID,
      auditor: 'Dominique',
      audit: sampleAuditFixture(referential),
      info: { ...info, ai: null },
      artifacts: createMemoryArtifactStore(),
    });
    expect(stored(repository, CLI_ID)).toMatchObject({
      auditor: 'Dominique',
      useAi: false,
      status: 'review',
    });
    expect(repository.getRun(CLI_ID)).toBeNull();
  });
});
