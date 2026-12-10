import type { PageAggregation } from '../aggregate/index.ts';
import type { ArtifactStore } from '../artifacts/index.ts';
import type { CollectError, PageSnapshot } from '../collect/index.ts';
import type { CriterionId, DetectorRun } from '../model/index.ts';
import type { ReportAi, ReportInfo } from '../report/index.ts';
import type { AuditPlan, PlannedPage, SampleAggregation, SampleAudit } from '../sample/index.ts';

/** Nom de la base dans un dossier de données (CLI `--data`, application `A11Y_DATA_DIR`). */
export const AUDIT_DATABASE_FILE = 'audits.db';

/** Statut final décidé par l'auditeur (spec 4.3, §6) ; absent : pas encore décidé. */
export type FinalStatus = 'C' | 'NC' | 'NA';

/**
 * État d'un audit (spec 5.2, §4) : `draft` créé dans l'application, pas lancé ; `running` moteur en
 * cours ; `interrupted` échec, arrêt ou processus disparu ; `review` résultats enregistrés, en relecture ;
 * `done` relecture terminée (5.5).
 */
export type AuditStatus = 'draft' | 'running' | 'interrupted' | 'review' | 'done';

export const AUDIT_STATUSES: readonly AuditStatus[] = [
  'draft',
  'running',
  'interrupted',
  'review',
  'done',
];

/** Délai sans battement de cœur au-delà duquel un lancement est considéré comme mort (spec 5.2, §5.3). */
export const RUN_STALE_AFTER_MS = 120_000;

export interface SavedAuditInput {
  /** UUID tiré avant le lancement : nom du dossier des preuves de l'audit. */
  id: string;
  name?: string;
  auditor?: string;
  audit: SampleAudit;
  /** Moteur, référentiel, IA : comme pour les rapports JSON. */
  info: ReportInfo;
  /** Entrepôt de l'audit : DOM rendu et capture pleine page y sont écrits (`page-n/snapshot/…`). */
  artifacts: ArtifactStore;
}

export interface StoredAuditSummary {
  id: string;
  name: string | null;
  auditor: string | null;
  /** Date ISO 8601 de l'enregistrement. */
  createdAt: string;
  status: AuditStatus;
  rgaaVersion: string;
  /** Pages du plan (brouillon compris). */
  pageCount: number;
  auditedPages: number;
  failedPages: number;
  /** Critères à décider : un par critère du référentiel et par page auditable (spec 5.1, §5). */
  verdictCount: number;
  /** Statuts finaux posés. */
  decidedCount: number;
}

/** Instantané sans DOM ni capture, remplacés par leurs références dans l'entrepôt de l'audit. */
export type StoredSnapshot = Omit<PageSnapshot, 'dom' | 'screenshot'> & {
  domRef: string;
  screenshotRef: string;
};

export type StoredPageAudit =
  | { ok: true; snapshot: StoredSnapshot; runs: DetectorRun[]; aggregation: PageAggregation }
  | { ok: false; requestedUrl: string; error: CollectError };

export interface FinalVerdict {
  status: FinalStatus;
  /** Date ISO 8601 de la dernière décision. */
  at: string;
}

export interface StoredPage {
  id: string;
  planned: PlannedPage;
  audit: StoredPageAudit;
  /** Statuts finaux décidés, par critère ; un critère non décidé est absent. */
  finalStatuses: Partial<Record<CriterionId, FinalVerdict>>;
}

export interface StoredAudit {
  id: string;
  name: string | null;
  auditor: string | null;
  createdAt: string;
  status: AuditStatus;
  engine: { name: string; version: string };
  rgaaVersion: string;
  ai: ReportAi | null;
  plan: AuditPlan;
  /** L'IA est-elle permise pour cet audit (case « Ne pas utiliser l'IA » décochée) ? */
  useAi: boolean;
  /** Pages auditées ; vide pour un brouillon ou un audit interrompu. */
  pages: StoredPage[];
  /** Verdicts de l'échantillon, recalculés à la lecture. */
  aggregation: SampleAggregation;
  warnings: string[];
}

export interface DecisionInput {
  auditId: string;
  pageId: string;
  criterion: CriterionId;
  /** `null` : revenir à « non décidé ». */
  to: FinalStatus | null;
  reason?: string;
  author?: string;
}

export interface DecisionRecord {
  auditId: string;
  pageId: string;
  criterion: CriterionId;
  /** Date ISO 8601. */
  at: string;
  from: FinalStatus | null;
  to: FinalStatus | null;
  reason: string | null;
  author: string | null;
}

/** Brouillon créé dans l'application (spec 5.2, §4.2). */
export interface DraftInput {
  id: string;
  name: string;
  auditor?: string;
  /** Validé par `parseAuditPlan`. */
  plan: AuditPlan;
  useAi: boolean;
  /** Moteur et référentiel de l'application qui crée le brouillon. */
  info: Pick<ReportInfo, 'engine' | 'referential'>;
}

export type DraftUpdate = Pick<DraftInput, 'name' | 'auditor' | 'plan' | 'useAi'>;

export type RunOutcome = 'running' | 'succeeded' | 'failed' | 'cancelled';

/** Un lancement du moteur sur un audit (table `audit_run`). */
export interface AuditRun {
  auditId: string;
  /** 1 pour le premier lancement, puis 2… */
  number: number;
  startedAt: string;
  finishedAt: string | null;
  pid: number | null;
  heartbeatAt: string;
  /** Page en cours (à partir de 1) ; 0 avant la première page. */
  position: number;
  total: number;
  url: string | null;
  outcome: RunOutcome;
  message: string | null;
}

export interface RunProgress {
  position: number;
  total: number;
  url: string;
}

export interface CompleteRunInput {
  audit: SampleAudit;
  info: ReportInfo;
  artifacts: ArtifactStore;
}

/** Port de persistance des audits (architecture, §8). */
export interface AuditRepository {
  /** Écrit DOM et captures dans l'entrepôt, puis l'audit en base dans une transaction. */
  saveAudit(input: SavedAuditInput): Promise<StoredAuditSummary>;
  /** Audit reconstitué ; `null` s'il est inconnu. */
  getAudit(auditId: string): StoredAudit | null;
  /** Du plus récent au plus ancien. */
  listAudits(): StoredAuditSummary[];
  recordDecision(decision: DecisionInput): DecisionRecord;
  /** Journal dans l'ordre d'écriture, filtré par page et critère s'ils sont donnés. */
  listDecisions(auditId: string, pageId?: string, criterion?: CriterionId): DecisionRecord[];
  /** Brouillon (spec 5.2, §4.2) ; identifiant pris : `AuditExistsError`. */
  createDraft(input: DraftInput): StoredAuditSummary;
  /** Hors brouillon : `AuditStateError` ; inconnu : `UnknownAuditError`. */
  updateDraft(auditId: string, update: DraftUpdate): StoredAuditSummary;
  deleteDraft(auditId: string): void;
  /** Brouillon ou interrompu → `running` ; autre audit en cours : `RunInProgressError`. */
  startRun(auditId: string, options: { pid: number | null }): AuditRun;
  /** Avancement et battement de cœur du lancement en cours ; hors `running` : `AuditStateError`. */
  heartbeat(auditId: string, progress?: RunProgress): void;
  /** Écrit les résultats (comme `saveAudit`), `running` → `review`. */
  completeRun(auditId: string, input: CompleteRunInput): Promise<StoredAuditSummary>;
  /** `running` → `interrupted`, lancement `failed` (ou `cancelled`). */
  failRun(auditId: string, failure: { message: string; cancelled?: boolean }): void;
  /** Dernier lancement ; `null` s'il n'y en a pas. */
  getRun(auditId: string): AuditRun | null;
  /** Lancements sans battement depuis `RUN_STALE_AFTER_MS` → `interrupted` ; rend les audits concernés. */
  expireStaleRuns(): string[];
  close(): void;
}

export interface SqliteRepositoryOptions {
  /** Horloge (tests). Défaut : `new Date()`. */
  now?: () => Date;
}

/** Fichier illisible par SQLite (pas une base, droits…). */
export class StoreOpenError extends Error {
  constructor(file: string, cause: unknown) {
    super(
      `Base d'audits illisible : ${file} : ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
    this.name = 'StoreOpenError';
  }
}

/** Base créée par une version plus récente de l'outil. */
export class StoreVersionError extends Error {
  readonly version: number;

  constructor(file: string, version: number, supported: number) {
    super(
      `Base d'audits de version ${version}, plus récente que celle de l'outil (${supported}) : ${file}`,
    );
    this.name = 'StoreVersionError';
    this.version = version;
  }
}

/** Donnée relue invalide : la base a été modifiée hors de l'outil. */
export class StoreCorruptError extends Error {
  constructor(message: string) {
    super(`Base d'audits corrompue : ${message}`);
    this.name = 'StoreCorruptError';
  }
}

/** Audit absent de la base. */
export class UnknownAuditError extends Error {
  constructor(auditId: string) {
    super(`Audit inconnu : ${auditId}`);
    this.name = 'UnknownAuditError';
  }
}

/** Opération impossible dans l'état actuel de l'audit. */
export class AuditStateError extends Error {
  readonly status: AuditStatus;

  constructor(auditId: string, status: AuditStatus, action: string) {
    super(`Impossible de ${action} l'audit ${auditId} : état ${status}.`);
    this.name = 'AuditStateError';
    this.status = status;
  }
}

/** Un autre audit est déjà en cours (un seul à la fois, spec 5.2, §4). */
export class RunInProgressError extends Error {
  readonly runningAuditId: string;

  constructor(runningAuditId: string) {
    super(`Un audit est déjà en cours : ${runningAuditId}`);
    this.name = 'RunInProgressError';
    this.runningAuditId = runningAuditId;
  }
}

export class AuditExistsError extends Error {
  constructor(id: string) {
    super(`Audit déjà enregistré : ${id}`);
    this.name = 'AuditExistsError';
  }
}

/** Audit, page ou critère sans verdict (page non auditable, critère `?` ou hors référentiel). */
export class UnknownVerdictError extends Error {
  constructor(auditId: string, pageId: string, criterion: string) {
    super(`Verdict inconnu : audit ${auditId}, ${pageId}, critère ${criterion}.`);
    this.name = 'UnknownVerdictError';
  }
}

/** Décision qui ne change pas le statut final. */
export class NoopDecisionError extends Error {
  constructor(status: FinalStatus | null) {
    super(`Décision sans effet : le statut final est déjà ${status ?? 'non décidé'}.`);
    this.name = 'NoopDecisionError';
  }
}
