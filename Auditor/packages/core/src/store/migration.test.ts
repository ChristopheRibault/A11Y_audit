import { copyFile, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, onTestFinished } from 'vitest';
import { loadRgaaReferential } from '../referential/index.ts';
import { buildSampleJsonReport } from '../report/index.ts';
import { reportInfoFixture, sampleAuditFixture } from './sample-audit.fixture.ts';
import {
  StoreOpenError,
  openSqliteAuditRepository,
  type AuditRepository,
  type DecisionRecord,
  type StoredAuditSummary,
} from './index.ts';

/**
 * Base enregistrée par l'outil en version 1 du schéma (étape 4.3) : audit « Essai » avec deux
 * décisions, audit sans nom ni IA ; et ce que la version 1 rendait pour elle (résumés, rapports JSON,
 * journal des décisions).
 */
const FIXTURE_DB = fileURLToPath(new URL('./__fixtures__/audits-v1.db', import.meta.url));
const FIXTURE_EXPECTED = fileURLToPath(
  new URL('./__fixtures__/audits-v1.expected.json', import.meta.url),
);

const AUDIT_ID = '6f1c3b9e-1d2a-4c55-9a0e-1f2e3d4c5b6a';
const OTHER_ID = '0b7e2a4c-8d1f-4e3a-b5c6-7d8e9f0a1b2c';

const referential = loadRgaaReferential('4.1.2');
const info = reportInfoFixture(referential);

interface ExpectedV1 {
  summaries: Omit<StoredAuditSummary, 'auditor'>[];
  reports: Record<string, unknown>;
  decisions: DecisionRecord[];
}

/** Copie de la base version 1 dans un dossier temporaire (la fixture n'est jamais modifiée). */
async function v1Copy(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'a11y-migration-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'audits.db');
  await copyFile(FIXTURE_DB, file);
  return file;
}

function open(file: string): AuditRepository {
  const repository = openSqliteAuditRepository(file);
  onTestFinished(() => repository.close());
  return repository;
}

function raw(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  onTestFinished(() => db.close());
  return db;
}

describe('migration de la base : version 1 → 2 (spec 5.2, §4.1)', () => {
  it('la fixture est bien une base version 1', async () => {
    const db = raw(await v1Copy());
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 1 });
  });

  it('ouverture : version 2, table audit_run, clés étrangères cohérentes', async () => {
    const file = await v1Copy();
    openSqliteAuditRepository(file).close();
    const db = raw(file);
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 2 });
    expect(
      db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'audit_run'")
        .get(),
    ).toEqual({ name: 'audit_run' });
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([]);
    expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' });
  });

  it('données identiques : résumés (auditeur absent), rapports JSON, journal des décisions', async () => {
    const expected = JSON.parse(await readFile(FIXTURE_EXPECTED, 'utf8')) as ExpectedV1;
    const repository = open(await v1Copy());
    expect(repository.listAudits()).toEqual(
      expected.summaries.map((summary) => ({ ...summary, auditor: null })),
    );
    for (const id of [AUDIT_ID, OTHER_ID]) {
      const audit = repository.getAudit(id);
      if (audit === null) throw new Error(`audit ${id} absent`);
      expect(JSON.parse(JSON.stringify(buildSampleJsonReport(audit, info)))).toEqual(
        expected.reports[id],
      );
    }
    expect(repository.listDecisions(AUDIT_ID)).toEqual(expected.decisions);
  });

  it('plan reconstruit depuis les pages ; IA permise si elle a été utilisée ; état à relire', async () => {
    const repository = open(await v1Copy());
    const plan = sampleAuditFixture(referential).plan;
    // Plan exact : ni libellé ni type `null` pour une page qui n'en avait pas.
    expect(repository.getAudit(AUDIT_ID)?.plan).toEqual(plan);
    expect(repository.getAudit(OTHER_ID)?.plan).toEqual(plan);
    expect(repository.getAudit(AUDIT_ID)).toMatchObject({
      useAi: true,
      auditor: null,
      status: 'review',
    });
    expect(repository.getAudit(OTHER_ID)).toMatchObject({ useAi: false });
    expect(repository.getRun(AUDIT_ID)).toBeNull();
  });

  it('base migrée : les décisions et les lancements fonctionnent', async () => {
    const repository = open(await v1Copy());
    repository.recordDecision({ auditId: AUDIT_ID, pageId: 'page-1', criterion: '1.2', to: 'NA' });
    expect(repository.listAudits().find((s) => s.id === AUDIT_ID)?.decidedCount).toBe(3);
    repository.createDraft({
      id: '1d2e3f4a-5b6c-4d7e-8f90-a1b2c3d4e5f6',
      name: 'Après migration',
      plan: { pages: [{ url: 'https://exemple.fr/' }] },
      useAi: false,
      info,
    });
    expect(repository.listAudits()).toHaveLength(3);
  });

  it('base version 1 incohérente (page sans audit) : migration refusée, base en version 1', async () => {
    const file = await v1Copy();
    const editor = new DatabaseSync(file);
    editor.exec('PRAGMA foreign_keys = OFF');
    editor.exec(
      "UPDATE page SET audit_id = 'audit-absent' WHERE rowid = (SELECT min(rowid) FROM page)",
    );
    editor.close();
    expect(() => openSqliteAuditRepository(file)).toThrow(StoreOpenError);
    expect(raw(file).prepare('PRAGMA user_version').get()).toEqual({ user_version: 1 });
  });

  it('échec au milieu de la migration : base intacte, toujours en version 1', async () => {
    const file = await v1Copy();
    // Objet qui gêne la migration : la table des lancements existe déjà, avec un autre schéma.
    const blocker = new DatabaseSync(file);
    blocker.exec('CREATE TABLE audit_run (x INTEGER)');
    blocker.close();
    expect(() => openSqliteAuditRepository(file)).toThrow(StoreOpenError);
    const db = raw(file);
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: 1 });
    expect(db.prepare('SELECT count(*) AS n FROM audit').get()).toEqual({ n: 2 });
    expect(db.prepare("SELECT sql FROM sqlite_master WHERE name = 'audit'").get()?.['sql']).toMatch(
      /CHECK \(status IN \('review', 'done'\)\)/,
    );
  });
});
