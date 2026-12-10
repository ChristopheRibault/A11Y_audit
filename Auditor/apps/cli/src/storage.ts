import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import {
  aggregateSample,
  createDirectoryArtifactStore,
  pageIdOf,
  type ArtifactStore,
  type AuditRepository,
  type PageAudit,
  type ReportInfo,
  type SampleAudit,
} from '@a11y-auditor/core';
import type { CliEnv } from './ai-setup.ts';
import type { AuditCommand } from './args.ts';

/** Nom de la base dans le dossier de données (spec 4.3, §4). */
export const DATABASE_FILE = 'audits.db';

/** Audit à enregistrer : base ouverte, identifiant tiré, entrepôt des preuves de l'audit. */
export interface Storage {
  dir: string;
  id: string;
  name?: string;
  repository: AuditRepository;
  artifacts: ArtifactStore;
}

/** Dossier de données : `--data`, sinon `A11Y_DATA_DIR` ; absent : rien n'est enregistré. */
export function dataDirOf(command: AuditCommand, env: CliEnv): string | undefined {
  const fromEnv = env['A11Y_DATA_DIR'];
  return command.data ?? (fromEnv === '' ? undefined : fromEnv);
}

/** Crée le dossier et ouvre la base ; une erreur (base illisible, plus récente) remonte telle quelle. */
export async function openStorage(
  dir: string,
  command: AuditCommand,
  openRepository: (file: string) => AuditRepository,
): Promise<Storage> {
  await mkdir(dir, { recursive: true });
  const repository = openRepository(join(dir, DATABASE_FILE));
  const id = randomUUID();
  return {
    dir,
    id,
    ...(command.name === undefined ? {} : { name: command.name }),
    repository,
    artifacts: createDirectoryArtifactStore(join(dir, 'artifacts', id)),
  };
}

/** Une adresse seule, enregistrée comme un échantillon d'une page (`page-1`). */
export function singlePageSample(url: string, audit: PageAudit, info: ReportInfo): SampleAudit {
  const page = { id: pageIdOf(0), planned: { url }, audit };
  return {
    plan: { pages: [page.planned] },
    pages: [page],
    aggregation: aggregateSample(
      [{ id: page.id, aggregation: audit.ok ? audit.aggregation : null }],
      info.referential,
    ),
    warnings: [],
  };
}
