import { readdir } from 'node:fs/promises';
import {
  auditPage,
  createDirectoryArtifactStore,
  buildJsonReport,
  createAuditContext,
  createAutoplayDetector,
  createAxeDetector,
  createDomInventoryDetector,
  createHtmlChecksDetector,
  createKeyboardDetector,
  createNewWindowDetector,
  createOrientationDetector,
  createFocusVisibleDetector,
  createReflowDetector,
  createSkipLinkDetector,
  createTextSpacingDetector,
  createTextZoomDetector,
  createNuHtmlDetector,
  engine,
  loadRgaaReferential,
} from '@a11y-auditor/core';
import { chromium, type BrowserContext } from 'playwright';
import { parseCliArgs } from './args.ts';
import { formatSummary } from './summary.ts';

/** Codes de sortie de la CLI. */
export const EXIT_CODE = {
  /** Audit effectué, quels que soient les verdicts. */
  ok: 0,
  /** Page non auditable (erreur de collecte). */
  notAuditable: 1,
  /** Usage incorrect (arguments). */
  usage: 2,
  /** Erreur imprévue (navigateur introuvable…). */
  unexpected: 3,
} as const;

export interface CliIo {
  stdout(text: string): void;
  stderr(text: string): void;
}

export interface OpenedContext {
  context: BrowserContext;
  /** Ferme le contexte et, en production, le navigateur. */
  close(): Promise<void>;
}

export interface CliDeps {
  openContext(): Promise<OpenedContext>;
}

const HELP_TEXT = `Pré-audit d'accessibilité RGAA 4.1.2 d'une page web.

Usage :
  a11y-audit <url>          résumé en français
  a11y-audit <url> --json   rapport JSON complet (sortie standard)
  --out <dossier>           captures de preuve écrites dans ce dossier (absent ou vide)
  a11y-audit --help         cette aide

Codes de sortie : 0 audit effectué ; 1 page non auditable ; 2 usage incorrect ; 3 erreur imprévue.
Pré-audit automatique : propositions à valider par un auditeur, pas un audit officiel.
`;

/** Production : Chromium lancé pour l'audit, contexte aux réglages par défaut (1280 × 800, fr-FR). */
const defaultDeps: CliDeps = {
  async openContext() {
    const browser = await chromium.launch();
    try {
      const context = await createAuditContext(browser);
      return { context, close: () => browser.close() };
    } catch (error) {
      await browser.close();
      throw error;
    }
  },
};

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Dossier de sortie utilisable (absent ou vide) ; sinon le message d'erreur d'usage. */
async function checkOutDir(dir: string): Promise<string | undefined> {
  try {
    const entries = await readdir(dir);
    return entries.length === 0 ? undefined : `Le dossier de sortie n'est pas vide : ${dir}`;
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    if (code === 'ENOENT') return undefined;
    if (code === 'ENOTDIR') return `Le chemin de sortie n'est pas un dossier : ${dir}`;
    throw error;
  }
}

async function audit(
  command: { url: string; json: boolean; out?: string },
  context: BrowserContext,
  io: CliIo,
) {
  const { url, json, out } = command;
  const referential = loadRgaaReferential('4.1.2');
  const result = await auditPage(context, url, {
    detectors: [
      createAxeDetector(),
      createHtmlChecksDetector(),
      createNuHtmlDetector(),
      createDomInventoryDetector(),
      createKeyboardDetector(),
      createSkipLinkDetector(),
      createReflowDetector(),
      createFocusVisibleDetector(),
      createTextZoomDetector(),
      createTextSpacingDetector(),
      createNewWindowDetector(),
      createOrientationDetector(),
      createAutoplayDetector(),
    ],
    referential,
    // Sans --out : entrepôt en mémoire de l'orchestrateur (captures perdues, références citées).
    ...(out === undefined ? {} : { artifacts: createDirectoryArtifactStore(out) }),
  });
  const report = buildJsonReport(result, { engine, referential });

  if (json) io.stdout(`${JSON.stringify(report, null, 2)}\n`);
  if (!('verdicts' in report)) {
    if (!json) io.stderr(`Page non auditable : ${report.error.message}\n`);
    return EXIT_CODE.notAuditable;
  }
  if (!json) io.stdout(formatSummary(report));
  return EXIT_CODE.ok;
}

/**
 * Exécute la CLI et renvoie son code de sortie. Le JSON et le résumé vont sur `stdout` ;
 * la progression et les erreurs sur `stderr`. Le navigateur est toujours fermé.
 */
export async function runCli(
  argv: readonly string[],
  io: CliIo,
  deps: CliDeps = defaultDeps,
): Promise<number> {
  const command = parseCliArgs(argv);
  if (command.kind === 'help') {
    io.stdout(HELP_TEXT);
    return EXIT_CODE.ok;
  }
  if (command.kind === 'usage-error') {
    io.stderr(`${command.message}\nAide : a11y-audit --help\n`);
    return EXIT_CODE.usage;
  }

  if (command.out !== undefined) {
    const problem = await checkOutDir(command.out);
    if (problem !== undefined) {
      io.stderr(`${problem}\nAide : a11y-audit --help\n`);
      return EXIT_CODE.usage;
    }
  }

  let opened: OpenedContext;
  try {
    opened = await deps.openContext();
  } catch (error) {
    io.stderr(
      `Impossible de lancer le navigateur : ${messageOf(error)}\n` +
        `Si Chromium n'est pas installé : pnpm setup:browsers (depuis Auditor/).\n`,
    );
    return EXIT_CODE.unexpected;
  }

  try {
    io.stderr(`Audit de ${command.url}…\n`);
    return await audit(command, opened.context, io);
  } catch (error) {
    io.stderr(`Erreur imprévue : ${messageOf(error)}\n`);
    return EXIT_CODE.unexpected;
  } finally {
    await opened.close();
  }
}
