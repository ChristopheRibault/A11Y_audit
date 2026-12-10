import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createMemoryArtifactStore, UnknownArtifactError } from '../artifacts/index.ts';
import { loadRgaaReferential } from '../referential/index.ts';
import { buildSampleJsonReport } from '../report/index.ts';
import type { SampleAudit } from '../sample/index.ts';
import {
  CAPTURE_PAGE_1,
  CAPTURE_PAGE_3,
  DOM_PAGE_1,
  DOM_PAGE_3,
  SPECIAL_TEXT,
  reportInfoFixture,
  sampleAuditFixture,
} from './sample-audit.fixture.ts';
import {
  AuditExistsError,
  NoopDecisionError,
  STORE_SCHEMA_VERSION,
  StoreCorruptError,
  StoreOpenError,
  StoreVersionError,
  UnknownVerdictError,
  openSqliteAuditRepository,
  type AuditRepository,
  type StoredAudit,
} from './index.ts';

const referential = loadRgaaReferential('4.1.2');
const info = reportInfoFixture(referential);

const AUDIT_ID = '6f1c3b9e-1d2a-4c55-9a0e-1f2e3d4c5b6a';
const OTHER_ID = '0b7e2a4c-8d1f-4e3a-b5c6-7d8e9f0a1b2c';
const NOW = '2026-12-10T12:00:00.000Z';

/** Horloge réglable : chaque appel rend la date courante. */
function clock(iso = NOW) {
  let current = new Date(iso);
  return {
    now: () => current,
    set: (next: string) => void (current = new Date(next)),
  };
}

/** Base en mémoire, fermée à la fin du test. */
function memoryRepository(now = clock().now): AuditRepository {
  const repository = openSqliteAuditRepository(':memory:', { now });
  onTestFinished(() => repository.close());
  return repository;
}

async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'a11y-store-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** Accès SQL direct à une base sur disque (contrôles du schéma), fermé à la fin du test. */
function rawDatabase(file: string): DatabaseSync {
  const db = new DatabaseSync(file);
  onTestFinished(() => db.close());
  return db;
}

async function saveFixture(repository: AuditRepository, id = AUDIT_ID, audit?: SampleAudit) {
  const artifacts = createMemoryArtifactStore();
  const summary = await repository.saveAudit({
    id,
    name: 'Essai',
    audit: audit ?? sampleAuditFixture(referential),
    info,
    artifacts,
  });
  return { artifacts, summary };
}

function storedAudit(repository: AuditRepository, id = AUDIT_ID): StoredAudit {
  const audit = repository.getAudit(id);
  if (audit === null) throw new Error(`audit ${id} absent`);
  return audit;
}

describe('openSqliteAuditRepository : ouverture et version du schéma (spec 4.3, §5.1)', () => {
  it('base neuve sur disque : schéma créé, version 2 (spec 5.2), journal WAL', async () => {
    const file = join(await temporaryDir(), 'audits.db');
    openSqliteAuditRepository(file).close();
    const db = rawDatabase(file);
    expect(db.prepare('PRAGMA user_version').get()).toEqual({ user_version: STORE_SCHEMA_VERSION });
    expect(STORE_SCHEMA_VERSION).toBe(2);
    expect(db.prepare('PRAGMA journal_mode').get()).toEqual({ journal_mode: 'wal' });
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => row['name']);
    expect(tables).toEqual(
      expect.arrayContaining([
        'audit',
        'page',
        'detector_run',
        'finding',
        'evidence',
        'criterion_verdict',
        'decision',
        'audit_run',
      ]),
    );
  });

  it('deuxième ouverture : rien ne change, les données sont gardées', async () => {
    const file = join(await temporaryDir(), 'audits.db');
    const first = openSqliteAuditRepository(file, { now: clock().now });
    await saveFixture(first);
    const before = storedAudit(first);
    first.close();
    const second = openSqliteAuditRepository(file);
    onTestFinished(() => second.close());
    expect(storedAudit(second)).toEqual(before);
    expect(rawDatabase(file).prepare('PRAGMA user_version').get()).toEqual({ user_version: 2 });
  });

  it('base d’une version plus récente : StoreVersionError, aucune écriture', async () => {
    const file = join(await temporaryDir(), 'audits.db');
    const db = new DatabaseSync(file);
    db.exec('PRAGMA user_version = 3');
    db.close();
    expect(() => openSqliteAuditRepository(file)).toThrow(StoreVersionError);
    expect(() => openSqliteAuditRepository(file)).toThrow(/version 3/);
    const raw = rawDatabase(file);
    expect(raw.prepare('PRAGMA user_version').get()).toEqual({ user_version: 3 });
    expect(
      raw.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table'").get(),
    ).toEqual({
      n: 0,
    });
  });

  it('fichier qui n’est pas une base SQLite : StoreOpenError avec le chemin', async () => {
    const file = join(await temporaryDir(), 'audits.db');
    await writeFile(file, 'Ceci n’est pas une base SQLite, mais un texte assez long pour être lu.');
    expect(() => openSqliteAuditRepository(file)).toThrow(StoreOpenError);
    expect(() => openSqliteAuditRepository(file)).toThrow(file);
  });
});

describe('saveAudit puis getAudit : aller-retour fidèle (spec 4.3, §7)', () => {
  it('résumé rendu par saveAudit et par listAudits', async () => {
    const repository = memoryRepository();
    const { summary } = await saveFixture(repository);
    const expected = {
      id: AUDIT_ID,
      name: 'Essai',
      // Étape 5.2 : auditeur (absent de la CLI).
      auditor: null,
      createdAt: NOW,
      status: 'review',
      rgaaVersion: '4.1.2',
      pageCount: 3,
      auditedPages: 2,
      failedPages: 1,
      // Étape 5.1 : avancement (106 critères × 2 pages auditables ; aucune décision).
      verdictCount: 212,
      decidedCount: 0,
    };
    expect(summary).toEqual(expected);
    expect(repository.listAudits()).toEqual([expected]);
  });

  it('en-tête : moteur, version du RGAA, IA, avertissements, plan ; nom absent → null', async () => {
    const repository = memoryRepository();
    const original = sampleAuditFixture(referential);
    await repository.saveAudit({
      id: AUDIT_ID,
      audit: original,
      info: { ...info, ai: null },
      artifacts: createMemoryArtifactStore(),
    });
    const stored = storedAudit(repository);
    expect(stored).toMatchObject({
      id: AUDIT_ID,
      name: null,
      createdAt: NOW,
      status: 'review',
      engine: info.engine,
      rgaaVersion: '4.1.2',
      ai: null,
    });
    expect(stored.warnings).toEqual(original.warnings);
    expect(stored.plan).toStrictEqual(original.plan);
  });

  it('bloc IA gardé tel quel', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    expect(storedAudit(repository).ai).toEqual(info.ai);
  });

  it('pages : ordre, page prévue, instantané sans DOM ni capture mais avec leurs références', async () => {
    const repository = memoryRepository();
    const original = sampleAuditFixture(referential);
    await saveFixture(repository, AUDIT_ID, original);
    const stored = storedAudit(repository);
    expect(stored.pages.map((page) => page.id)).toEqual(['page-1', 'page-2', 'page-3']);
    stored.pages.forEach((page, index) => {
      expect(page.planned).toStrictEqual(original.pages[index]?.planned);
    });
    for (const id of ['page-1', 'page-3']) {
      const origin = original.pages.find((page) => page.id === id)?.audit;
      const page = stored.pages.find((p) => p.id === id)?.audit;
      if (origin?.ok !== true || page?.ok !== true) throw new Error('page auditable attendue');
      const { dom, screenshot, ...meta } = origin.snapshot;
      void dom;
      void screenshot;
      expect(page.snapshot).toStrictEqual({
        ...meta,
        domRef: `${id}/snapshot/dom.html`,
        screenshotRef: `${id}/snapshot/capture.png`,
      });
    }
  });

  it('page non auditable : adresse demandée et erreur de collecte', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    expect(storedAudit(repository).pages[1]?.audit).toStrictEqual({
      ok: false,
      requestedUrl: 'https://exemple.fr/absente',
      error: { kind: 'http_status', status: 404, message: 'Réponse HTTP 404.' },
    });
  });

  it('exécutions, constats et preuves : égaux et dans le même ordre (échec et « ? » compris)', async () => {
    const repository = memoryRepository();
    const original = sampleAuditFixture(referential);
    await saveFixture(repository, AUDIT_ID, original);
    const stored = storedAudit(repository);
    for (const index of [0, 2]) {
      const origin = original.pages[index]?.audit;
      const page = stored.pages[index]?.audit;
      if (origin?.ok !== true || page?.ok !== true) throw new Error('page auditable attendue');
      expect(page.runs).toStrictEqual(origin.runs);
    }
  });

  it('verdicts proposés de chaque page : égaux (constats, couverture, échecs, « non applicable », non rattachés, avertissements)', async () => {
    const repository = memoryRepository();
    const original = sampleAuditFixture(referential);
    await saveFixture(repository, AUDIT_ID, original);
    const stored = storedAudit(repository);
    for (const index of [0, 2]) {
      const origin = original.pages[index]?.audit;
      const page = stored.pages[index]?.audit;
      if (origin?.ok !== true || page?.ok !== true) throw new Error('page auditable attendue');
      expect(page.aggregation).toStrictEqual(origin.aggregation);
    }
  });

  it('verdicts proposés stockés, pas recalculés : un statut écrit par le moteur est rendu tel quel', async () => {
    const repository = memoryRepository();
    const original = sampleAuditFixture(referential);
    const page = original.pages[2]?.audit;
    if (page?.ok !== true) throw new Error('page auditable attendue');
    // Statut que l'agrégateur actuel ne donnerait pas pour ces exécutions (aucun constat sur 1.1).
    const verdict = page.aggregation.verdicts.find((v) => v.criterion === '1.1');
    if (verdict === undefined) throw new Error('verdict 1.1 attendu');
    verdict.proposedStatus = 'a_verifier';
    await saveFixture(repository, AUDIT_ID, original);
    const stored = storedAudit(repository).pages[2]?.audit;
    if (stored?.ok !== true) throw new Error('page auditable attendue');
    expect(stored.aggregation.verdicts.find((v) => v.criterion === '1.1')?.proposedStatus).toBe(
      'a_verifier',
    );
  });

  it('verdicts de l’échantillon recalculés à la lecture : égaux à ceux d’origine', async () => {
    const repository = memoryRepository();
    const original = sampleAuditFixture(referential);
    await saveFixture(repository, AUDIT_ID, original);
    expect(storedAudit(repository).aggregation).toStrictEqual(original.aggregation);
  });

  it('rapport JSON d’échantillon identique à celui de l’audit d’origine', async () => {
    const repository = memoryRepository();
    const original = sampleAuditFixture(referential);
    await saveFixture(repository, AUDIT_ID, original);
    expect(buildSampleJsonReport(storedAudit(repository), info)).toStrictEqual(
      buildSampleJsonReport(original, info),
    );
  });

  it('textes rendus à l’identique : espaces insécables, guillemets, apostrophes, émoji', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    const page = storedAudit(repository).pages[0]?.audit;
    if (page?.ok !== true) throw new Error('page auditable attendue');
    const link = page.aggregation.verdicts.find((v) => v.criterion === '6.1')?.findings[0];
    expect(link?.message).toBe(SPECIAL_TEXT);
    expect(link?.evidence[1]).toEqual({ kind: 'excerpt', value: SPECIAL_TEXT });
  });

  it('aucun statut final à l’enregistrement', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    for (const page of storedAudit(repository).pages) expect(page.finalStatuses).toEqual({});
  });

  it('audit inconnu : null', () => {
    expect(memoryRepository().getAudit(OTHER_ID)).toBeNull();
  });
});

describe('saveAudit : preuves de la page (spec 4.3, §4)', () => {
  it('DOM rendu et capture pleine page écrits sous page-n/snapshot/ ; rien pour une page non auditable', async () => {
    const repository = memoryRepository();
    const { artifacts } = await saveFixture(repository);
    const text = new TextDecoder().decode(await artifacts.get('page-1/snapshot/dom.html'));
    expect(text).toBe(DOM_PAGE_1);
    expect(await artifacts.get('page-1/snapshot/capture.png')).toEqual(CAPTURE_PAGE_1);
    expect(new TextDecoder().decode(await artifacts.get('page-3/snapshot/dom.html'))).toBe(
      DOM_PAGE_3,
    );
    expect(await artifacts.get('page-3/snapshot/capture.png')).toEqual(CAPTURE_PAGE_3);
    await expect(artifacts.get('page-2/snapshot/dom.html')).rejects.toThrow(UnknownArtifactError);
  });
});

describe('saveAudit : transaction et identifiant (spec 4.3, §7)', () => {
  it('échec d’écriture en base au milieu : aucun audit enregistré', async () => {
    const repository = memoryRepository();
    const broken = sampleAuditFixture(referential);
    const page = broken.pages[0]?.audit;
    if (page?.ok !== true || page.runs[0]?.outcome !== 'succeeded') throw new Error('fixture');
    // Niveau hors énumération : refusé par la contrainte CHECK, après l'écriture de l'audit et des pages.
    (page.runs[0].result.findings[0] as { level: string }).level = 'autre';
    await expect(saveFixture(repository, AUDIT_ID, broken)).rejects.toThrow();
    expect(repository.getAudit(AUDIT_ID)).toBeNull();
    expect(repository.listAudits()).toEqual([]);
  });

  it('identifiant déjà enregistré : AuditExistsError, rien d’écrit dans l’entrepôt', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    const artifacts = createMemoryArtifactStore();
    await expect(
      repository.saveAudit({
        id: AUDIT_ID,
        audit: sampleAuditFixture(referential),
        info,
        artifacts,
      }),
    ).rejects.toThrow(AuditExistsError);
    await expect(artifacts.get('page-1/snapshot/dom.html')).rejects.toThrow(UnknownArtifactError);
    expect(repository.listAudits()).toHaveLength(1);
  });
});

describe('résumé : avancement des décisions (spec 5.1, §5)', () => {
  it('critères à décider et statuts finaux posés, après des décisions et un retour à « non décidé »', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    const target = { auditId: AUDIT_ID, pageId: 'page-1' };
    repository.recordDecision({ ...target, criterion: '1.1', to: 'NC' });
    repository.recordDecision({ ...target, criterion: '5.1', to: 'NA' });
    repository.recordDecision({ ...target, pageId: 'page-3', criterion: '1.1', to: 'C' });
    repository.recordDecision({ ...target, criterion: '1.1', to: null });
    expect(repository.listAudits()[0]).toMatchObject({ verdictCount: 212, decidedCount: 2 });
  });

  it('décomptes propres à chaque audit', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    await saveFixture(repository, OTHER_ID);
    repository.recordDecision({ auditId: OTHER_ID, pageId: 'page-1', criterion: '1.1', to: 'C' });
    const counts = Object.fromEntries(
      repository.listAudits().map((audit) => [audit.id, [audit.verdictCount, audit.decidedCount]]),
    );
    expect(counts).toEqual({ [AUDIT_ID]: [212, 0], [OTHER_ID]: [212, 1] });
  });
});

describe('listAudits (spec 4.3, §7)', () => {
  it('du plus récent au plus ancien', async () => {
    const time = clock('2026-12-08T09:00:00.000Z');
    const repository = memoryRepository(time.now);
    await saveFixture(repository, AUDIT_ID);
    time.set('2026-12-09T09:00:00.000Z');
    await saveFixture(repository, OTHER_ID);
    expect(repository.listAudits().map((audit) => [audit.id, audit.createdAt])).toEqual([
      [OTHER_ID, '2026-12-09T09:00:00.000Z'],
      [AUDIT_ID, '2026-12-08T09:00:00.000Z'],
    ]);
  });

  it('base vide : liste vide', () => {
    expect(memoryRepository().listAudits()).toEqual([]);
  });
});

describe('recordDecision : statut final et journal (spec 4.3, §6)', () => {
  const target = { auditId: AUDIT_ID, pageId: 'page-1', criterion: '1.1' };

  it('première décision : statut final posé, décision rendue (de « non décidé » à NC)', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    const record = repository.recordDecision({
      ...target,
      to: 'NC',
      reason: 'Logo sans alternative, confirmé.',
      author: 'Camille',
    });
    expect(record).toEqual({
      ...target,
      at: NOW,
      from: null,
      to: 'NC',
      reason: 'Logo sans alternative, confirmé.',
      author: 'Camille',
    });
    expect(storedAudit(repository).pages[0]?.finalStatuses).toEqual({
      '1.1': { status: 'NC', at: NOW },
    });
  });

  it('changements successifs : ancien statut relevé ; retour à « non décidé » ; journal dans l’ordre', async () => {
    const time = clock('2026-12-10T12:00:00.000Z');
    const repository = memoryRepository(time.now);
    await saveFixture(repository);
    repository.recordDecision({ ...target, to: 'NC' });
    time.set('2026-12-10T12:05:00.000Z');
    expect(repository.recordDecision({ ...target, to: 'C' })).toMatchObject({
      from: 'NC',
      to: 'C',
    });
    expect(storedAudit(repository).pages[0]?.finalStatuses).toEqual({
      '1.1': { status: 'C', at: '2026-12-10T12:05:00.000Z' },
    });
    time.set('2026-12-10T12:10:00.000Z');
    expect(repository.recordDecision({ ...target, to: null })).toMatchObject({
      from: 'C',
      to: null,
    });
    expect(storedAudit(repository).pages[0]?.finalStatuses).toEqual({});
    expect(repository.listDecisions(AUDIT_ID)).toEqual([
      {
        ...target,
        at: '2026-12-10T12:00:00.000Z',
        from: null,
        to: 'NC',
        reason: null,
        author: null,
      },
      {
        ...target,
        at: '2026-12-10T12:05:00.000Z',
        from: 'NC',
        to: 'C',
        reason: null,
        author: null,
      },
      {
        ...target,
        at: '2026-12-10T12:10:00.000Z',
        from: 'C',
        to: null,
        reason: null,
        author: null,
      },
    ]);
  });

  it('NA accepté ; journal filtré par page et par critère', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    repository.recordDecision({ ...target, to: 'NC' });
    repository.recordDecision({ ...target, criterion: '5.1', to: 'NA' });
    repository.recordDecision({ ...target, pageId: 'page-3', to: 'C' });
    expect(repository.listDecisions(AUDIT_ID)).toHaveLength(3);
    expect(repository.listDecisions(AUDIT_ID, 'page-1').map((d) => d.criterion)).toEqual([
      '1.1',
      '5.1',
    ]);
    expect(repository.listDecisions(AUDIT_ID, 'page-1', '5.1').map((d) => d.to)).toEqual(['NA']);
    expect(repository.listDecisions(AUDIT_ID, 'page-3').map((d) => d.to)).toEqual(['C']);
  });

  it('décision sans effet : NoopDecisionError, rien d’écrit', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    expect(() => repository.recordDecision({ ...target, to: null })).toThrow(NoopDecisionError);
    repository.recordDecision({ ...target, to: 'NC' });
    expect(() => repository.recordDecision({ ...target, to: 'NC' })).toThrow(NoopDecisionError);
    expect(repository.listDecisions(AUDIT_ID)).toHaveLength(1);
  });

  it.each([
    ['audit inconnu', { auditId: OTHER_ID }],
    ['page inconnue', { pageId: 'page-9' }],
    ['page non auditable', { pageId: 'page-2' }],
    ['critère hors référentiel', { criterion: '99.1' }],
    ['critère « ? »', { criterion: '?' }],
  ])('%s : UnknownVerdictError, rien d’écrit', async (_, change) => {
    const repository = memoryRepository();
    await saveFixture(repository);
    expect(() => repository.recordDecision({ ...target, ...change, to: 'C' })).toThrow(
      UnknownVerdictError,
    );
    expect(repository.listDecisions(AUDIT_ID)).toEqual([]);
  });

  it('motif coupé à 2 000 caractères, auteur à 100, « … » compris', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    const record = repository.recordDecision({
      ...target,
      to: 'NC',
      reason: 'm'.repeat(2500),
      author: 'a'.repeat(150),
    });
    expect(record.reason).toBe(`${'m'.repeat(1999)}…`);
    expect(record.author).toBe(`${'a'.repeat(99)}…`);
    expect(repository.listDecisions(AUDIT_ID)[0]).toMatchObject({
      reason: record.reason,
      author: record.author,
    });
  });

  it('décisions propres à un audit : un autre audit enregistré ensuite n’y touche pas', async () => {
    const repository = memoryRepository();
    await saveFixture(repository);
    repository.recordDecision({ ...target, to: 'NC' });
    await saveFixture(repository, OTHER_ID);
    expect(storedAudit(repository, OTHER_ID).pages[0]?.finalStatuses).toEqual({});
    expect(repository.listDecisions(OTHER_ID)).toEqual([]);
    expect(storedAudit(repository).pages[0]?.finalStatuses).toEqual({
      '1.1': { status: 'NC', at: NOW },
    });
  });
});

describe('garanties de la base (spec 4.3, §5 et §6)', () => {
  async function savedFile() {
    const file = join(await temporaryDir(), 'audits.db');
    const repository = openSqliteAuditRepository(file, { now: clock().now });
    onTestFinished(() => repository.close());
    await saveFixture(repository);
    repository.recordDecision({ auditId: AUDIT_ID, pageId: 'page-1', criterion: '1.1', to: 'NC' });
    return { file, repository, db: rawDatabase(file) };
  }

  it('journal en ajout seul : UPDATE et DELETE refusés par la base', async () => {
    const { db } = await savedFile();
    expect(() => db.exec("UPDATE decision SET reason = 'modifié'")).toThrow();
    expect(() => db.exec('DELETE FROM decision')).toThrow();
    expect(db.prepare('SELECT count(*) AS n FROM decision').get()).toEqual({ n: 1 });
  });

  it.each([
    ["UPDATE finding SET level = 'autre'"],
    ["UPDATE criterion_verdict SET proposed_status = 'conforme'"],
    ["UPDATE criterion_verdict SET final_status = 'conforme'"],
    ["UPDATE detector_run SET outcome = 'peut-etre'"],
    ["UPDATE evidence SET kind = 'video'"],
  ])('valeur hors énumération refusée (CHECK) : %s', async (sql) => {
    const { db } = await savedFile();
    expect(() => db.exec(sql)).toThrow();
  });

  it('donnée modifiée hors de l’outil et devenue invalide : StoreCorruptError à la lecture', async () => {
    const { db, repository } = await savedFile();
    db.exec(`UPDATE evidence SET data = '{"kind":"element"}' WHERE kind = 'element'`);
    expect(() => repository.getAudit(AUDIT_ID)).toThrow(StoreCorruptError);
  });

  it('version du RGAA inconnue de l’outil : StoreCorruptError à la lecture', async () => {
    const { db, repository } = await savedFile();
    db.exec("UPDATE audit SET rgaa_version = '9.9'");
    expect(() => repository.getAudit(AUDIT_ID)).toThrow('version du RGAA inconnue : 9.9.');
  });
});
