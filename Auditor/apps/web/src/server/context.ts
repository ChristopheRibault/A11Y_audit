import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  AUDIT_DATABASE_FILE,
  loadRgaaReferential,
  openSqliteAuditRepository,
  StoreOpenError,
  StoreVersionError,
  type AuditRepository,
  type RgaaReferential,
} from '@a11y-auditor/core/store';

/** Dépendances des services (spec 5.1, §4) : construites ici, seul endroit qui lit l'environnement. */
export interface ServiceContext {
  repository: AuditRepository;
  referential: RgaaReferential;
  /** Fuseau des dates affichées (IANA, ex. `Europe/Paris`). */
  timeZone: string;
}

/** État des données (spec 5.1, §5) : chaque cas a son écran. */
export type DataState =
  | { kind: 'ready'; context: ServiceContext }
  | { kind: 'not-configured' }
  | { kind: 'no-database'; dataDir: string }
  | { kind: 'error'; message: string };

export type DataEnv = Readonly<Record<string, string | undefined>>;

export interface ResolveOptions {
  /** Ouverture du dépôt (tests). Défaut : `openSqliteAuditRepository`. */
  open?: (file: string) => AuditRepository;
  /** Défaut : fuseau du système. */
  timeZone?: string;
}

/** Lit `A11Y_DATA_DIR` et ouvre la base si elle existe ; ne crée jamais la base. */
export function resolveDataState(env: DataEnv, options: ResolveOptions = {}): DataState {
  const dataDir = env['A11Y_DATA_DIR']?.trim() ?? '';
  if (dataDir === '') return { kind: 'not-configured' };
  const file = join(dataDir, AUDIT_DATABASE_FILE);
  if (!existsSync(file)) return { kind: 'no-database', dataDir };
  const open = options.open ?? ((path: string) => openSqliteAuditRepository(path));
  try {
    return {
      kind: 'ready',
      context: {
        repository: open(file),
        referential: loadRgaaReferential('4.1.2'),
        timeZone: options.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    };
  } catch (error) {
    if (error instanceof StoreOpenError || error instanceof StoreVersionError) {
      return { kind: 'error', message: error.message };
    }
    throw error;
  }
}

let current: DataState | undefined;

/**
 * État des données du processus : une base ouverte est gardée d'une requête à l'autre ; les autres
 * états sont réévalués à chaque requête (une base créée entre-temps par la CLI est alors ouverte).
 */
export function getDataState(): DataState {
  if (current?.kind === 'ready') return current;
  current = resolveDataState(process.env);
  return current;
}
