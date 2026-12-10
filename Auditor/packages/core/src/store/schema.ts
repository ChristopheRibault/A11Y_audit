import { DatabaseSync } from 'node:sqlite';
import { StoreOpenError, StoreVersionError } from './types.ts';

/**
 * Migrations du schéma (spec 4.3, §5.1) : la migration d'indice `i` mène de la version `i` à `i + 1`.
 * Tables `STRICT` : SQLite refuse une valeur du mauvais type.
 */
const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE audit (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    name TEXT,
    status TEXT NOT NULL CHECK (status IN ('review', 'done')),
    rgaa_version TEXT NOT NULL,
    engine_name TEXT NOT NULL,
    engine_version TEXT NOT NULL,
    ai TEXT,
    warnings TEXT NOT NULL
  ) STRICT;

  CREATE TABLE page (
    id INTEGER PRIMARY KEY,
    audit_id TEXT NOT NULL REFERENCES audit (id),
    page_id TEXT NOT NULL,
    position INTEGER NOT NULL,
    url TEXT NOT NULL,
    label TEXT,
    type TEXT,
    page_group TEXT,
    requested_url TEXT NOT NULL,
    error TEXT,
    final_url TEXT,
    http_status INTEGER,
    content_type TEXT,
    doctype TEXT,
    lang TEXT,
    title TEXT,
    viewport TEXT,
    browser TEXT,
    collected_at TEXT,
    duration_ms INTEGER,
    warnings TEXT,
    dom_ref TEXT,
    screenshot_ref TEXT,
    aggregation_warnings TEXT,
    UNIQUE (audit_id, page_id)
  ) STRICT;

  CREATE TABLE detector_run (
    id INTEGER PRIMARY KEY,
    page_rowid INTEGER NOT NULL REFERENCES page (id),
    position INTEGER NOT NULL,
    detector TEXT NOT NULL,
    detector_version TEXT NOT NULL,
    criteria TEXT NOT NULL,
    started_at TEXT NOT NULL,
    duration_ms INTEGER NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('succeeded', 'failed')),
    error TEXT,
    not_applicable TEXT,
    warnings TEXT
  ) STRICT;

  CREATE TABLE finding (
    id INTEGER PRIMARY KEY,
    run_rowid INTEGER NOT NULL REFERENCES detector_run (id),
    position INTEGER NOT NULL,
    criterion TEXT NOT NULL,
    test TEXT,
    detector TEXT NOT NULL,
    rule_id TEXT NOT NULL,
    level TEXT NOT NULL CHECK (level IN ('certain', 'ai', 'review')),
    message TEXT NOT NULL,
    recommendation TEXT,
    help_url TEXT
  ) STRICT;

  CREATE TABLE evidence (
    id INTEGER PRIMARY KEY,
    finding_rowid INTEGER NOT NULL REFERENCES finding (id),
    position INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('element', 'excerpt', 'measure', 'screenshot')),
    data TEXT NOT NULL
  ) STRICT;

  CREATE TABLE criterion_verdict (
    id INTEGER PRIMARY KEY,
    page_rowid INTEGER NOT NULL REFERENCES page (id),
    position INTEGER NOT NULL,
    criterion TEXT NOT NULL,
    proposed_status TEXT NOT NULL CHECK (proposed_status IN
      ('non_conforme', 'a_verifier', 'aucun_probleme_detecte', 'non_applicable', 'non_evalue')),
    covered_by TEXT NOT NULL,
    failed_detectors TEXT NOT NULL,
    not_applicable_by TEXT NOT NULL,
    final_status TEXT CHECK (final_status IN ('C', 'NC', 'NA')),
    final_at TEXT,
    UNIQUE (page_rowid, criterion)
  ) STRICT;

  CREATE TABLE decision (
    id INTEGER PRIMARY KEY,
    verdict_rowid INTEGER NOT NULL REFERENCES criterion_verdict (id),
    at TEXT NOT NULL,
    from_status TEXT CHECK (from_status IN ('C', 'NC', 'NA')),
    to_status TEXT CHECK (to_status IN ('C', 'NC', 'NA')),
    reason TEXT,
    author TEXT
  ) STRICT;

  CREATE TRIGGER decision_no_update BEFORE UPDATE ON decision
  BEGIN SELECT RAISE(ABORT, 'Journal des décisions en ajout seul : modification refusée.'); END;

  CREATE TRIGGER decision_no_delete BEFORE DELETE ON decision
  BEGIN SELECT RAISE(ABORT, 'Journal des décisions en ajout seul : suppression refusée.'); END;

  CREATE INDEX detector_run_page ON detector_run (page_rowid);
  CREATE INDEX finding_run ON finding (run_rowid);
  CREATE INDEX evidence_finding ON evidence (finding_rowid);
  CREATE INDEX decision_verdict ON decision (verdict_rowid);
  `,
  // Version 2 (spec 5.2, §4.1) : états de l'application, plan, auditeur, IA permise, lancements.
  // SQLite ne modifie pas une contrainte CHECK : table `audit` reconstruite (rowid gardé : ordre
  // des audits de même date), plan reconstruit depuis les pages (`json_patch` retire les nulls).
  `
  CREATE TABLE audit_v2 (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    name TEXT,
    auditor TEXT,
    status TEXT NOT NULL CHECK (status IN ('draft', 'running', 'interrupted', 'review', 'done')),
    rgaa_version TEXT NOT NULL,
    engine_name TEXT NOT NULL,
    engine_version TEXT NOT NULL,
    plan TEXT NOT NULL,
    use_ai INTEGER NOT NULL CHECK (use_ai IN (0, 1)),
    ai TEXT,
    warnings TEXT NOT NULL
  ) STRICT;

  INSERT INTO audit_v2 (rowid, id, created_at, name, auditor, status, rgaa_version, engine_name,
    engine_version, plan, use_ai, ai, warnings)
  SELECT a.rowid, a.id, a.created_at, a.name, NULL, a.status, a.rgaa_version, a.engine_name,
    a.engine_version,
    (SELECT json_object('pages', json_group_array(
        json_patch('{}', json_object('url', p.url, 'label', p.label, 'type', p.type,
          'group', p.page_group))
        ORDER BY p.position))
      FROM page p WHERE p.audit_id = a.id),
    a.ai IS NOT NULL, a.ai, a.warnings
  FROM audit a;

  DROP TABLE audit;
  ALTER TABLE audit_v2 RENAME TO audit;

  CREATE TABLE audit_run (
    id INTEGER PRIMARY KEY,
    audit_id TEXT NOT NULL REFERENCES audit (id),
    number INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    finished_at TEXT,
    pid INTEGER,
    heartbeat_at TEXT NOT NULL,
    position INTEGER NOT NULL,
    total INTEGER NOT NULL,
    url TEXT,
    outcome TEXT NOT NULL CHECK (outcome IN ('running', 'succeeded', 'failed', 'cancelled')),
    message TEXT,
    UNIQUE (audit_id, number)
  ) STRICT;
  `,
];

/** Version du schéma de la base (`PRAGMA user_version`). */
export const STORE_SCHEMA_VERSION = MIGRATIONS.length;

function userVersion(db: DatabaseSync): number {
  const row = db.prepare('PRAGMA user_version').get();
  return Number(row?.['user_version'] ?? 0);
}

/**
 * Applique les migrations manquantes dans une transaction. Clés étrangères suspendues pendant la
 * migration (une table reconstruite est supprimée puis remplacée ; le pragma est sans effet dans une
 * transaction), puis vérifiées avant la validation.
 */
function migrate(db: DatabaseSync, from: number): void {
  if (from === STORE_SCHEMA_VERSION) return;
  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const script of MIGRATIONS.slice(from)) db.exec(script);
    const broken = db.prepare('PRAGMA foreign_key_check').all();
    if (broken.length > 0) {
      throw new Error(`clés étrangères incohérentes après migration : ${JSON.stringify(broken)}`);
    }
    db.exec(`PRAGMA user_version = ${STORE_SCHEMA_VERSION}`);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/**
 * Ouvre la base, vérifie sa version avant toute écriture, puis la met à jour.
 * Fichier illisible : `StoreOpenError` ; version plus récente : `StoreVersionError`.
 */
export function openDatabase(file: string): DatabaseSync {
  let db: DatabaseSync | undefined;
  let version: number;
  try {
    db = new DatabaseSync(file);
    version = userVersion(db);
  } catch (error) {
    db?.close();
    throw new StoreOpenError(file, error);
  }
  if (version > STORE_SCHEMA_VERSION) {
    db.close();
    throw new StoreVersionError(file, version, STORE_SCHEMA_VERSION);
  }
  try {
    db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA busy_timeout = 5000');
    migrate(db, version);
    db.exec('PRAGMA foreign_keys = ON');
  } catch (error) {
    db.close();
    throw new StoreOpenError(file, error);
  }
  return db;
}
