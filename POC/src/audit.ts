import { runAiChecks } from './ai/checks.js';
import type { LlmClient } from './ai/llm.js';
import { collectPage, type CollectOptions } from './collect.js';
import { axeToFindings, customFindings } from './detect.js';
import { AI_CRITERIA, COVERED, CRITERIA, DYNAMIC_CRITERIA, MANUAL_CHECKLIST, criterionSort } from './rgaa.js';
import type { AuditReport, CriterionRow, Finding } from './types.js';

function buildCriteriaRows(findings: Finding[], aiEnabled: boolean, dynamicEnabled: boolean): CriterionRow[] {
  const isEvaluated = (c: string) =>
    COVERED.has(c) && (aiEnabled || !AI_CRITERIA.includes(c)) && (dynamicEnabled || !DYNAMIC_CRITERIA.includes(c));
  const byCriterion = new Map<string, Finding[]>();
  for (const f of findings) {
    const list = byCriterion.get(f.criterion) ?? [];
    list.push(f);
    byCriterion.set(f.criterion, list);
  }

  const ids = new Set([...Object.keys(CRITERIA), ...byCriterion.keys()]);
  return [...ids].sort(criterionSort).map((criterion) => {
    const list = byCriterion.get(criterion) ?? [];
    const hasCertain = list.some((f) => f.level === 'certain' && f.status === 'non_conforme');
    return {
      criterion,
      title: CRITERIA[criterion] ?? 'Règle axe-core pas encore rattachée à un critère RGAA',
      status: hasCertain
        ? 'non_conforme'
        : list.length > 0
          ? 'a_verifier'
          : isEvaluated(criterion)
            ? 'aucun_probleme_detecte'
            : 'non_evalue',
      findings: list,
    };
  });
}

export async function auditUrl(
  url: string,
  outDir: string,
  llm: LlmClient | null,
  opts: CollectOptions = { dynamic: true },
): Promise<AuditReport> {
  const warnings: string[] = [];
  const collected = await collectPage(url, outDir, opts);

  const findings: Finding[] = [
    ...axeToFindings(collected.violations, 'certain', 'axe'),
    ...axeToFindings(collected.incomplete, 'review', 'axe-review'),
    ...customFindings(collected.data),
    ...collected.dynamicFindings,
  ];
  warnings.push(...collected.dynamicWarnings);

  if (!opts.dynamic) {
    warnings.push('Tests dynamiques désactivés : les critères 7.3, 10.11 et 12.9 ne sont pas évalués.');
  }

  if (llm) {
    const ai = await runAiChecks(llm, collected.data);
    findings.push(...ai.findings);
    warnings.push(...ai.warnings);
  } else {
    warnings.push('Analyse IA désactivée : les critères de pertinence (1.3, 6.1, 8.6, 11.2) ne sont pas évalués.');
  }

  return {
    url,
    date: new Date().toISOString(),
    aiEnabled: llm !== null,
    model: llm?.model ?? null,
    page: { title: collected.data.title, lang: collected.data.lang },
    findings,
    criteria: buildCriteriaRows(findings, llm !== null, opts.dynamic),
    manualChecklist: MANUAL_CHECKLIST,
    warnings,
    screenshot: collected.screenshot,
  };
}
