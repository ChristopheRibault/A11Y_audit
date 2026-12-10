import type { BrowserContext } from 'playwright-core';
import { z } from 'zod';
import { aggregatePage, type PageAggregation } from '../aggregate/index.ts';
import {
  createMemoryArtifactStore,
  isArtifactKeySegment,
  SNAPSHOT_ARTIFACT_DIR,
  scopeArtifactStore,
  type ArtifactStore,
} from '../artifacts/index.ts';
import {
  collectPage,
  loadPage,
  type CollectError,
  type CollectOptions,
  type PageSnapshot,
} from '../collect/index.ts';
import {
  detectorResultSchema,
  type Detector,
  type DetectorContext,
  type DetectorResult,
  type DetectorRun,
} from '../model/index.ts';
import type { RgaaReferential } from '../referential/index.ts';

const DEFAULT_DETECTOR_TIMEOUT_MS = 60_000;

export interface AuditPageOptions {
  /** Détecteurs : statiques d'abord, puis dynamiques, puis IA ; dans l'ordre reçu au sein d'un type. */
  detectors: readonly Detector[];
  referential: RgaaReferential;
  /** Délais de chargement de la page (collecteur). */
  collect?: CollectOptions;
  /** Délai maximal par détecteur, en millisecondes. Défaut : 60 000. Le délai propre d'un détecteur prime. */
  detectorTimeoutMs?: number;
  /** Entrepôt des fichiers de preuve. Défaut : entrepôt en mémoire, propre à l'audit. */
  artifacts?: ArtifactStore;
  /**
   * Relevés des détecteurs d'échantillon (spec 4.2) : exécutés après les détecteurs, sur la page du
   * collecteur, isolés comme un détecteur. Leurs données sont rendues dans `collected`.
   */
  collectors?: readonly PageCollector[];
}

/** Relevé d'un détecteur d'échantillon sur une page. */
export interface PageCollector {
  id: string;
  /** Délai propre, en millisecondes ; sinon celui de l'audit. */
  timeoutMs?: number;
  collect(ctx: DetectorContext): Promise<unknown>;
}

/** Issue d'un relevé : données, ou message d'échec. */
export type CollectedData = { startedAt: string; durationMs: number } & (
  { ok: true; data: unknown } | { ok: false; message: string }
);

export type PageAudit =
  | {
      ok: true;
      snapshot: PageSnapshot;
      runs: DetectorRun[];
      aggregation: PageAggregation;
      /** Relevés des détecteurs d'échantillon, par identifiant (absent sans relevé demandé). */
      collected?: Record<string, CollectedData>;
    }
  | { ok: false; requestedUrl: string; error: CollectError };

type Settled = { ok: true; result: DetectorResult } | { ok: false; message: string };

const KIND_ORDER: Record<Detector['kind'], number> = { static: 0, dynamic: 1, ai: 2 };

/** Ids uniques, et utilisables comme préfixe des fichiers de preuve (`<id>/…`). */
function assertValidIds(detectors: readonly { id: string }[]): void {
  const seen = new Set<string>();
  for (const { id } of detectors) {
    if (!isArtifactKeySegment(id)) {
      throw new Error(
        `Identifiant de détecteur invalide : « ${id} » (attendu : minuscules, chiffres, « . », « _ », « - »).`,
      );
    }
    if (id === SNAPSHOT_ARTIFACT_DIR) {
      throw new Error(`Identifiant de détecteur réservé : « ${id} ».`);
    }
    if (seen.has(id)) throw new Error(`Deux détecteurs portent le même identifiant : « ${id} ».`);
    seen.add(id);
  }
}

/** Ordre d'exécution : par type (tri stable : l'ordre reçu est gardé au sein d'un type). */
function executionOrder(detectors: readonly Detector[]): Detector[] {
  return [...detectors].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
}

function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.trim() === '' ? 'Erreur du détecteur, sans message.' : message;
}

/**
 * Exécute un détecteur sans jamais lever d'erreur : plantage (même synchrone), délai dépassé
 * ou résultat invalide donnent `{ ok: false }`. Seul un résultat valide pour le schéma est accepté.
 */
async function settle(
  detector: Detector,
  ctx: DetectorContext,
  timeoutMs: number,
): Promise<Settled> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Délai dépassé : ${timeoutMs.toLocaleString('fr-FR')} ms.`));
    }, timeoutMs);
  });
  try {
    // Une erreur levée de façon synchrone par `run` est aussi rattrapée par ce `try`.
    const raw = await Promise.race([detector.run(ctx), timeout]);
    const parsed = detectorResultSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, message: `Résultat invalide : ${z.prettifyError(parsed.error)}` };
    }
    return { ok: true, result: parsed.data };
  } catch (error) {
    return { ok: false, message: messageOf(error) };
  } finally {
    clearTimeout(timer);
  }
}

/** Relevé isolé : plantage ou délai dépassé donnent un échec, jamais d'exception. */
async function settleCollector(
  collector: PageCollector,
  ctx: DetectorContext,
  timeoutMs: number,
): Promise<CollectedData> {
  const startedAt = new Date().toISOString();
  const start = performance.now();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`Délai dépassé : ${timeoutMs.toLocaleString('fr-FR')} ms.`));
    }, timeoutMs);
  });
  const elapsed = () => Math.round(performance.now() - start);
  try {
    const data: unknown = await Promise.race([collector.collect(ctx), timeout]);
    return { ok: true, data, startedAt, durationMs: elapsed() };
  } catch (error) {
    return { ok: false, message: messageOf(error), startedAt, durationMs: elapsed() };
  } finally {
    clearTimeout(timer);
  }
}

/** Relevés des détecteurs d'échantillon, l'un après l'autre, sur la page du collecteur. */
async function runCollectors(
  collectors: readonly PageCollector[],
  makeContext: (id: string) => DetectorContext,
  defaultTimeoutMs: number,
): Promise<Record<string, CollectedData>> {
  const collected: Record<string, CollectedData> = {};
  for (const collector of collectors) {
    const ctx = makeContext(collector.id);
    const timeoutMs = collector.timeoutMs ?? defaultTimeoutMs;
    // Séquentiel voulu : les relevés partagent la page.
    collected[collector.id] = await settleCollector(collector, ctx, timeoutMs); // NOSONAR
  }
  return collected;
}

/**
 * Détecteur dynamique : page neuve du même contexte, chargée à l'URL finale, fermée après lui quelle que
 * soit l'issue (ce qui arrête aussi un détecteur qui continuerait après son délai).
 */
async function settleOnCleanPage(
  context: BrowserContext,
  detector: Detector,
  ctx: DetectorContext,
  options: { collect?: CollectOptions; timeoutMs: number },
): Promise<Settled> {
  const page = await context.newPage();
  try {
    const loaded = await loadPage(page, ctx.url, options.collect);
    if (!loaded.ok)
      return { ok: false, message: `Page propre impossible : ${loaded.error.message}` };
    return await settle(detector, { ...ctx, page }, options.timeoutMs);
  } finally {
    await page.close();
  }
}

/** Exécute un détecteur et enregistre son exécution (couverture recopiée au moment de l'exécution). */
async function runDetector(
  detector: Detector,
  execute: () => Promise<Settled>,
): Promise<DetectorRun> {
  const startedAt = new Date().toISOString();
  const start = performance.now();
  const settled = await execute();
  const base = {
    detector: detector.id,
    detectorVersion: detector.version,
    criteria: [...detector.criteria],
    startedAt,
    durationMs: Math.round(performance.now() - start),
  };
  return settled.ok
    ? { ...base, outcome: 'succeeded', result: settled.result }
    : { ...base, outcome: 'failed', error: { message: settled.message } };
}

/**
 * Audite une page : collecte, exécution isolée de chaque détecteur (un échec est enregistré
 * et n'arrête pas les suivants), puis agrégation. Les statiques partagent la page du collecteur ;
 * chaque dynamique a sa page neuve. Toutes les pages sont fermées ; le contexte reste ouvert.
 */
export async function auditPage(
  context: BrowserContext,
  url: string,
  options: AuditPageOptions,
): Promise<PageAudit> {
  const collectors = options.collectors ?? [];
  assertValidIds([...options.detectors, ...collectors]);
  const { detectorTimeoutMs = DEFAULT_DETECTOR_TIMEOUT_MS } = options;
  const artifacts = options.artifacts ?? createMemoryArtifactStore();

  const collected = await collectPage(context, url, options.collect);
  if (!collected.ok) return { ok: false, requestedUrl: url, error: collected.error };

  const { snapshot, page } = collected;
  try {
    const runs: DetectorRun[] = [];
    // L'un après l'autre, volontairement : les statiques partagent la même page (spec 1.5, choix 2),
    // et les dynamiques agissent sur le navigateur (focus, taille de fenêtre).
    const contextFor = (id: string): DetectorContext => ({
      url: snapshot.finalUrl,
      page,
      snapshot,
      artifacts: scopeArtifactStore(artifacts, id),
    });
    for (const detector of executionOrder(options.detectors)) {
      const ctx = contextFor(detector.id);
      // Délai propre du détecteur (IA : 150 s) ; sinon celui de l'audit.
      const timeoutMs = detector.timeoutMs ?? detectorTimeoutMs;
      const execute =
        detector.kind === 'dynamic'
          ? () => settleOnCleanPage(context, detector, ctx, { collect: options.collect, timeoutMs })
          : () => settle(detector, ctx, timeoutMs);
      runs.push(await runDetector(detector, execute)); // NOSONAR : séquentiel voulu
    }
    const aggregation = aggregatePage(runs, options.referential);
    if (collectors.length === 0) return { ok: true, snapshot, runs, aggregation };
    // Après tous les détecteurs : la page du collecteur n'est pas touchée par les dynamiques.
    const collected = await runCollectors(collectors, contextFor, detectorTimeoutMs);
    return { ok: true, snapshot, runs, aggregation, collected };
  } finally {
    await page.close();
  }
}
