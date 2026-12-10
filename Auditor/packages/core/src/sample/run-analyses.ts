import { z } from 'zod';
import { aggregatePage } from '../aggregate/index.ts';
import { detectorResultSchema, type DetectorRun } from '../model/index.ts';
import type { CollectedData } from '../orchestrate/index.ts';
import type { RgaaReferential } from '../referential/index.ts';
import type { SamplePageAudit } from './audit-sample.ts';
import {
  DEFAULT_PAGE_GROUP,
  type SampleAnalysis,
  type SampleDetector,
  type SamplePageData,
} from './sample-detector.ts';

type AuditedPage = SamplePageAudit & { audit: Extract<SamplePageAudit['audit'], { ok: true }> };

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function collectedOf(page: AuditedPage, id: string): CollectedData | undefined {
  return page.audit.collected?.[id];
}

/** Analyse isolée : un plantage donne le message d'échec, jamais d'exception. */
function settleAnalysis(
  detector: SampleDetector,
  data: SamplePageData<unknown>[],
): SampleAnalysis | string {
  try {
    return detector.analyze(data);
  } catch (error) {
    return `Analyse impossible : ${messageOf(error)}`;
  }
}

/** Exécution d'un détecteur d'échantillon sur une page (spec 4.2 §15). */
function runFor(
  detector: SampleDetector,
  page: AuditedPage,
  analysis: SampleAnalysis | string,
): DetectorRun {
  const collected = collectedOf(page, detector.id);
  const base = {
    detector: detector.id,
    detectorVersion: detector.version,
    startedAt: collected?.startedAt ?? new Date().toISOString(),
    durationMs: collected?.durationMs ?? 0,
  };
  const failed = (message: string): DetectorRun => ({
    ...base,
    criteria: [...detector.criteria],
    outcome: 'failed',
    error: { message },
  });
  if (collected === undefined) return failed('Relevé absent.');
  if (!collected.ok) return failed(`Relevé impossible : ${collected.message}`);
  if (typeof analysis === 'string') return failed(analysis);
  const outcome = analysis.pages[page.id];
  if (outcome === undefined) {
    return {
      ...base,
      criteria: [],
      outcome: 'succeeded',
      result: { findings: [], notApplicable: [], warnings: [] },
    };
  }
  const parsed = detectorResultSchema.safeParse(outcome.result);
  if (!parsed.success) return failed(`Résultat invalide : ${z.prettifyError(parsed.error)}`);
  return { ...base, criteria: [...outcome.criteria], outcome: 'succeeded', result: parsed.data };
}

/**
 * Analyses des détecteurs d'échantillon (spec 4.2 §10) : une exécution ajoutée à chaque page relevée,
 * agrégation de la page recalculée. Pure. Avertissements préfixés par l'id du détecteur.
 */
export function runSampleAnalyses(
  pages: readonly SamplePageAudit[],
  detectors: readonly SampleDetector[],
  referential: RgaaReferential,
): { pages: SamplePageAudit[]; warnings: string[] } {
  const audited = (page: SamplePageAudit): page is AuditedPage => page.audit.ok;
  const added = new Map<string, DetectorRun[]>();
  const warnings: string[] = [];
  for (const detector of detectors) {
    const data = pages.filter(audited).flatMap((page): SamplePageData<unknown>[] => {
      const collected = collectedOf(page, detector.id);
      if (collected?.ok !== true) return [];
      const { type, group = DEFAULT_PAGE_GROUP } = page.planned;
      return [
        {
          id: page.id,
          url: page.audit.snapshot.finalUrl,
          ...(type === undefined ? {} : { type }),
          group,
          data: collected.data,
        },
      ];
    });
    const analysis = settleAnalysis(detector, data);
    if (typeof analysis !== 'string') {
      warnings.push(...analysis.warnings.map((w) => `${detector.id} : ${w}`));
    }
    for (const page of pages.filter(audited)) {
      added.set(page.id, [...(added.get(page.id) ?? []), runFor(detector, page, analysis)]);
    }
  }
  const updated = pages.map((page): SamplePageAudit => {
    const runs = added.get(page.id);
    if (!page.audit.ok || runs === undefined) return page;
    const allRuns = [...page.audit.runs, ...runs];
    return {
      ...page,
      audit: { ...page.audit, runs: allRuns, aggregation: aggregatePage(allRuns, referential) },
    };
  });
  return { pages: updated, warnings };
}
