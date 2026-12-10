import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import {
  auditPage,
  auditSample,
  openSqliteAuditRepository,
  scopeArtifactStore,
  type ReportInfo,
  type SampleAudit,
  buildSampleJsonReport,
  parseAuditPlan,
  planFromUrls,
  type AuditPlan,
  type Detector,
  type ReportAi,
  createAiTextDetectors,
  createSiteConsistencyDetector,
  createDirectoryArtifactStore,
  createLlmClient,
  pageIdOf,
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
  type AuditRepository,
  type LlmClient,
  type LlmClientConfig,
} from '@a11y-auditor/core';
import { chromium, type BrowserContext } from 'playwright';
import { defaultAiBudgetUsd, setupAi, type AiSetup, type CliEnv } from './ai-setup.ts';
import { parseCliArgs, type AuditCommand } from './args.ts';
import { formatSampleSummary } from './sample-summary.ts';
import { dataDirOf, openStorage, singlePageSample, type Storage } from './storage.ts';
import { formatSummary } from './summary.ts';

/** Codes de sortie de la CLI. */
export const EXIT_CODE = {
  /** Audit effectué (au moins une page de l'échantillon), quels que soient les verdicts. */
  ok: 0,
  /** Page non auditable (erreur de collecte) ; échantillon : aucune page auditable. */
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
  /** Défaut `process.env`. */
  env?: CliEnv;
  /** Défaut : dossier personnel de l'utilisateur. */
  homeDir?: string;
  /** Défaut : `createLlmClient` de core. */
  createLlmClient?: (config: LlmClientConfig) => LlmClient;
  /** Ouverture de la base des audits (étape 4.3). Défaut : `openSqliteAuditRepository` de core. */
  openRepository?: (file: string) => AuditRepository;
}

const HELP_TEXT = `Pré-audit d'accessibilité RGAA 4.1.2 d'une page web ou d'un échantillon de pages.

Usage :
  a11y-audit <url>          résumé en français
  a11y-audit <url> --json   rapport JSON complet (sortie standard)
  a11y-audit <url> [<url>…] échantillon de plusieurs pages (page-1, page-2…)
  a11y-audit --plan <fichier.json>
                            échantillon décrit par un plan : { "pages": [{ "url", "label"?, "type"? }] }
                            types : accueil, contact, mentions-legales, accessibilite, plan-du-site,
                            aide, authentification, autre ; 50 pages au plus
  --out <dossier>           captures de preuve écrites dans ce dossier (absent ou vide ; un sous-dossier par page)
  --data <dossier>          audit enregistré dans ce dossier (base audits.db, preuves dans artifacts/<id>/),
                            pour la relecture ; défaut : variable A11Y_DATA_DIR, sinon rien n'est enregistré
  --name <texte>            nom de l'audit enregistré
  --no-ai                   aucun envoi au modèle de langage (critères 1.3, 6.1, 8.6, 11.2 non évalués)
  --ai-budget <dollars>     plafond de coût de l'IA pour tout l'audit (défaut 0,25 par page, au moins 1)
  --no-cache                réponses du modèle ni lues ni écrites dans le cache
  a11y-audit --help         cette aide

IA (jugement de pertinence des textes), active dès qu'un fournisseur est configuré :
  ANTHROPIC_API_KEY         clé Anthropic (suffit à activer l'IA)
  A11Y_LLM_PROVIDER         anthropic ou openai-compatible (Mistral, Ollama…)
  A11Y_LLM_MODEL, A11Y_LLM_BASE_URL, A11Y_LLM_API_KEY, A11Y_LLM_EFFORT
  A11Y_LLM_PRICE_INPUT, A11Y_LLM_PRICE_OUTPUT   prix en dollars par million de jetons (modèle hors table)
  A11Y_LLM_CACHE_DIR        dossier du cache (défaut ~/.cache/a11y-auditor/llm)

Codes de sortie : 0 audit effectué ; 1 page non auditable (échantillon : aucune page auditable) ; 2 usage incorrect ; 3 erreur imprévue.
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

/** Pages à auditer : une adresse seule (rapport de page) ou un plan (rapport d'échantillon). */
type Target = { kind: 'page'; url: string } | { kind: 'sample'; plan: AuditPlan };

async function readPlanFile(path: string): Promise<AuditPlan | string> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? error.code : undefined;
    if (code === 'ENOENT') return `Plan introuvable : ${path}`;
    return `Plan illisible : ${path} : ${messageOf(error)}`;
  }
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (error) {
    return `Plan illisible : ${path} : JSON invalide (${messageOf(error)}).`;
  }
  const parsed = parseAuditPlan(raw);
  return parsed.ok ? parsed.plan : parsed.message;
}

/** Cible de l'audit, ou message d'erreur d'usage ; avant d'ouvrir le navigateur. */
async function resolveTarget(command: AuditCommand): Promise<Target | string> {
  if (command.plan !== undefined) {
    const plan = await readPlanFile(command.plan);
    return typeof plan === 'string' ? plan : { kind: 'sample', plan };
  }
  const [first] = command.urls;
  // Une adresse seule : rapport de page, comportement d'avant l'échantillon.
  if (command.urls.length === 1 && first !== undefined) return { kind: 'page', url: first };
  const parsed = planFromUrls(command.urls);
  return parsed.ok ? { kind: 'sample', plan: parsed.plan } : parsed.message;
}

function createDetectors(ai: AiSetup): Detector[] {
  return [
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
    // Type `ai` : exécutés en dernier par l'orchestrateur.
    ...(ai.kind === 'enabled' ? createAiTextDetectors({ gateway: ai.gateway }) : []),
  ];
}

/** Bloc `ai` du rapport : lu après l'audit, pour la dépense totale. */
function reportAi(ai: AiSetup): ReportAi | null {
  return ai.kind === 'enabled'
    ? {
        provider: ai.gateway.provider,
        model: ai.gateway.model,
        spentUsd: ai.budget.spentUsd,
        maxUsd: ai.budget.maxUsd,
      }
    : null;
}

interface AuditRun {
  command: AuditCommand;
  context: BrowserContext;
  io: CliIo;
  ai: AiSetup;
  /** Dossier de données (étape 4.3) ; absent : rien n'est enregistré. */
  storage?: Storage;
}

/** Entrepôt des preuves : dossier de données, sinon `--out`, sinon mémoire (captures perdues, références citées). */
function artifactsOf({ command, storage }: AuditRun) {
  if (storage !== undefined) return { artifacts: storage.artifacts };
  return command.out === undefined ? {} : { artifacts: createDirectoryArtifactStore(command.out) };
}

function auditOptions(run: AuditRun) {
  return {
    detectors: createDetectors(run.ai),
    referential: loadRgaaReferential('4.1.2'),
    ...artifactsOf(run),
  };
}

/**
 * Enregistre l'audit (après l'affichage du rapport) ; renvoie le code d'échec, ou `undefined`
 * si tout va bien ou s'il n'y a rien à enregistrer.
 */
async function saveAudit(
  run: AuditRun,
  audit: SampleAudit,
  info: ReportInfo,
): Promise<number | undefined> {
  const { storage, io } = run;
  if (storage === undefined) return undefined;
  try {
    await storage.repository.saveAudit({
      id: storage.id,
      ...(storage.name === undefined ? {} : { name: storage.name }),
      audit,
      info,
      artifacts: storage.artifacts,
    });
  } catch (error) {
    io.stderr(`Enregistrement de l’audit impossible : ${messageOf(error)}\n`);
    return EXIT_CODE.unexpected;
  }
  io.stderr(`Audit enregistré : ${storage.id} (${storage.dir})\n`);
  return undefined;
}

function summaryOptions(ai: AiSetup): { aiDisabled?: string } {
  return ai.kind === 'disabled' ? { aiDisabled: ai.reason } : {};
}

async function auditOnePage(run: AuditRun, url: string): Promise<number> {
  const { command, context, io, ai } = run;
  io.stderr(`Audit de ${url}…\n`);
  const options = auditOptions(run);
  // Enregistré comme un échantillon d'une page : preuves rangées sous `page-1/`.
  const artifacts =
    run.storage === undefined
      ? {}
      : { artifacts: scopeArtifactStore(run.storage.artifacts, pageIdOf(0)) };
  const result = await auditPage(context, url, { ...options, ...artifacts });
  const info = { engine, referential: options.referential, ai: reportAi(ai) };
  const report = buildJsonReport(result, info);

  if (command.json) io.stdout(`${JSON.stringify(report, null, 2)}\n`);
  let code: number = EXIT_CODE.ok;
  if ('verdicts' in report) {
    if (!command.json) io.stdout(formatSummary(report, summaryOptions(ai)));
  } else {
    if (!command.json) io.stderr(`Page non auditable : ${report.error.message}\n`);
    code = EXIT_CODE.notAuditable;
  }
  return (await saveAudit(run, singlePageSample(url, result, info), info)) ?? code;
}

async function auditPlan(run: AuditRun, plan: AuditPlan): Promise<number> {
  const { command, context, io, ai } = run;
  const options = auditOptions(run);
  const result = await auditSample(context, plan, {
    ...options,
    // Critères inter-pages (11.3, 12.1, 12.2, 12.4, 12.5) : seulement pour un échantillon.
    sampleDetectors: [createSiteConsistencyDetector()],
    onPage: (position, total, page) => io.stderr(`Page ${position}/${total} : ${page.url}\n`),
  });
  const info = { engine, referential: options.referential, ai: reportAi(ai) };
  const report = buildSampleJsonReport(result, info);
  io.stdout(
    command.json
      ? `${JSON.stringify(report, null, 2)}\n`
      : formatSampleSummary(report, summaryOptions(ai)),
  );
  const code = report.sample.auditedPages > 0 ? EXIT_CODE.ok : EXIT_CODE.notAuditable;
  return (await saveAudit(run, result, info)) ?? code;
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

  const env = deps.env ?? process.env;
  const dataDir = dataDirOf(command, env);
  if (dataDir !== undefined && command.out !== undefined) {
    io.stderr(
      '--out ne se combine pas avec le dossier de données (--data ou A11Y_DATA_DIR) : les preuves y sont rangées.\n' +
        'Aide : a11y-audit --help\n',
    );
    return EXIT_CODE.usage;
  }

  if (command.out !== undefined) {
    const problem = await checkOutDir(command.out);
    if (problem !== undefined) {
      io.stderr(`${problem}\nAide : a11y-audit --help\n`);
      return EXIT_CODE.usage;
    }
  }

  // Avant d'ouvrir le navigateur : un plan ou une configuration invalide est une erreur d'usage.
  const target = await resolveTarget(command);
  if (typeof target === 'string') {
    io.stderr(`${target}\nAide : a11y-audit --help\n`);
    return EXIT_CODE.usage;
  }
  const pageCount = target.kind === 'page' ? 1 : target.plan.pages.length;
  const ai = setupAi(
    {
      enabled: command.ai,
      cache: command.cache,
      budgetUsd: command.aiBudgetUsd ?? defaultAiBudgetUsd(pageCount),
    },
    env,
    { createClient: deps.createLlmClient ?? createLlmClient, homeDir: deps.homeDir ?? homedir() },
  );
  if (ai.kind === 'invalid') {
    io.stderr(`${ai.message}\nAide : a11y-audit --help\n`);
    return EXIT_CODE.usage;
  }
  if (ai.kind === 'disabled') io.stderr(`${ai.notice}\n`);

  // Base ouverte avant le navigateur : illisible ou trop récente, c'est une erreur d'usage.
  let storage: Storage | undefined;
  if (dataDir !== undefined) {
    try {
      storage = await openStorage(
        dataDir,
        command,
        deps.openRepository ?? openSqliteAuditRepository,
      );
    } catch (error) {
      io.stderr(`${messageOf(error)}\nAide : a11y-audit --help\n`);
      return EXIT_CODE.usage;
    }
  }
  try {
    return await runAudit(command, target, io, ai, deps, storage);
  } finally {
    storage?.repository.close();
  }
}

async function runAudit(
  command: AuditCommand,
  target: Target,
  io: CliIo,
  ai: AiSetup,
  deps: CliDeps,
  storage: Storage | undefined,
): Promise<number> {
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
    const run: AuditRun = {
      command,
      context: opened.context,
      io,
      ai,
      ...(storage === undefined ? {} : { storage }),
    };
    return await (target.kind === 'page'
      ? auditOnePage(run, target.url)
      : auditPlan(run, target.plan));
  } catch (error) {
    io.stderr(`Erreur imprévue : ${messageOf(error)}\n`);
    return EXIT_CODE.unexpected;
  } finally {
    await opened.close();
  }
}
