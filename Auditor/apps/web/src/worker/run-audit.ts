// Processus de travail (spec 5.2, §5.1) : `node src/worker/run-audit.ts <id>`, lancé par l'application.
// Construit les dépendances réelles et appelle `runAudit` ; le déroulé est testé à part.
import { homedir } from 'node:os';
import { join } from 'node:path';

// Arrêt demandé par l'application (`SIGTERM`) : écouté avant de charger le moteur, long à importer.
// Sans cela, un arrêt pendant le chargement tuerait le processus sans rien enregistrer.
const controller = new AbortController();
process.once('SIGTERM', () => {
  controller.abort();
});

const {
  AUDIT_DATABASE_FILE,
  aiReportOf,
  createDirectoryArtifactStore,
  createLlmClient,
  createStandardDetectors,
  createStandardSampleDetectors,
  defaultAiBudgetUsd,
  engine,
  loadRgaaReferential,
  openSqliteAuditRepository,
  setupAi,
} = await import('@a11y-auditor/core');
const { chromium } = await import('playwright');
const { runAudit } = await import('../server/worker/audit-job.ts');

/** Identifiant d'audit : un UUID, seul argument accepté (spec 5.2, §8). */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function main(): Promise<number> {
  const [auditId] = process.argv.slice(2);
  const dataDir = process.env['A11Y_DATA_DIR']?.trim() ?? '';
  if (auditId === undefined || !UUID.test(auditId) || dataDir === '') {
    console.error('Usage : A11Y_DATA_DIR=<dossier> node src/worker/run-audit.ts <identifiant>');
    return 2;
  }
  const repository = openSqliteAuditRepository(join(dataDir, AUDIT_DATABASE_FILE));
  try {
    const outcome = await runAudit(auditId, {
      repository,
      referential: loadRgaaReferential('4.1.2'),
      engine,
      launchBrowser: () => chromium.launch(),
      setupEngine({ useAi, pageCount }) {
        const ai = setupAi(
          { enabled: useAi, cache: true, budgetUsd: defaultAiBudgetUsd(pageCount) },
          process.env,
          { createClient: createLlmClient, homeDir: homedir() },
        );
        if (ai.kind === 'invalid') throw new Error(ai.message);
        return {
          detectors: createStandardDetectors(ai),
          sampleDetectors: createStandardSampleDetectors(),
          ai: () => aiReportOf(ai),
        };
      },
      artifactsFor: (id) => createDirectoryArtifactStore(join(dataDir, 'artifacts', id)),
      signal: controller.signal,
    });
    console.error(`Audit ${auditId} : ${outcome}`);
    return outcome === 'failed' ? 1 : 0;
  } finally {
    repository.close();
  }
}

process.exitCode = await main();
