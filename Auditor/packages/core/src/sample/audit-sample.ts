import type { BrowserContext } from 'playwright-core';
import {
  createMemoryArtifactStore,
  scopeArtifactStore,
  type ArtifactStore,
} from '../artifacts/index.ts';
import type { DetectorContext } from '../model/index.ts';
import { auditPage, type AuditPageOptions, type PageAudit } from '../orchestrate/index.ts';
import { aggregateSample, type SampleAggregation } from './aggregate-sample.ts';
import { pageIdOf, type AuditPlan, type PlannedPage } from './plan.ts';
import { runSampleAnalyses } from './run-analyses.ts';
import type { SampleDetector } from './sample-detector.ts';

export interface AuditSampleOptions extends Omit<AuditPageOptions, 'artifacts'> {
  /** Entrepôt des fichiers de preuve, préfixé par page (`page-2/…`). Défaut : mémoire. */
  artifacts?: ArtifactStore;
  /** Détecteurs d'échantillon (spec 4.2) : relevé sur chaque page, analyse à la fin. */
  sampleDetectors?: readonly SampleDetector[];
  /** Progression : position (à partir de 1), nombre de pages, page commencée. */
  onPage?: (position: number, total: number, page: PlannedPage) => void;
}

export interface SamplePageAudit {
  id: string;
  planned: PlannedPage;
  audit: PageAudit;
}

export interface SampleAudit {
  plan: AuditPlan;
  pages: SamplePageAudit[];
  aggregation: SampleAggregation;
  /** Avertissements de l'échantillon (pages qui aboutissent à la même adresse). */
  warnings: string[];
}

/** Pages auditées qui aboutissent à une adresse finale déjà atteinte par une page précédente. */
function sameFinalUrlWarnings(pages: readonly SamplePageAudit[]): string[] {
  const firstByUrl = new Map<string, string>();
  const warnings: string[] = [];
  for (const { id, audit } of pages) {
    if (!audit.ok) continue;
    const url = audit.snapshot.finalUrl;
    const first = firstByUrl.get(url);
    if (first === undefined) firstByUrl.set(url, id);
    else warnings.push(`${first} et ${id} aboutissent à la même adresse : ${url}`);
  }
  return warnings;
}

/** Audite les pages du plan l'une après l'autre ; une page en échec n'arrête pas les autres. */
export async function auditSample(
  context: BrowserContext,
  plan: AuditPlan,
  sampleOptions: AuditSampleOptions,
): Promise<SampleAudit> {
  const {
    artifacts = createMemoryArtifactStore(),
    onPage,
    sampleDetectors = [],
    ...pageOptions
  } = sampleOptions;
  const collectors = sampleDetectors.map((detector) => ({
    id: detector.id,
    collect: (ctx: DetectorContext) => detector.collect(ctx),
    ...(detector.timeoutMs === undefined ? {} : { timeoutMs: detector.timeoutMs }),
  }));
  const pages: SamplePageAudit[] = [];
  const total = plan.pages.length;
  // Une page après l'autre, dans le même contexte (cookies gardés) : ordre du plan voulu.
  for (const [index, planned] of plan.pages.entries()) {
    const id = pageIdOf(index);
    onPage?.(index + 1, total, planned);
    const options = {
      ...pageOptions,
      artifacts: scopeArtifactStore(artifacts, id),
      ...(collectors.length === 0 ? {} : { collectors }),
    };
    const audit = await auditPage(context, planned.url, options); // NOSONAR : séquentiel voulu
    pages.push({ id, planned, audit });
  }
  const analysed = runSampleAnalyses(pages, sampleDetectors, pageOptions.referential);
  const aggregation = aggregateSample(
    analysed.pages.map(({ id, audit }) => ({
      id,
      aggregation: audit.ok ? audit.aggregation : null,
    })),
    pageOptions.referential,
  );
  return {
    plan,
    pages: analysed.pages,
    aggregation,
    warnings: [...sameFinalUrlWarnings(analysed.pages), ...analysed.warnings],
  };
}
