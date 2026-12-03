import { runAiChecks } from './ai/checks.js';
import type { LlmClient } from './ai/llm.js';
import { collectPage } from './collect.js';
import { axeToFindings, customFindings } from './detect.js';
import { CRITERIA, MANUAL_CHECKLIST, criterionSort } from './rgaa.js';
import type { AuditReport, CriterionRow, Finding } from './types.js';

/** Critères que seule l'IA évalue : sans IA, on ne peut pas dire « aucun problème ». */
const AI_ONLY = new Set(['1.3', '6.1', '8.6', '11.2']);

function buildCriteriaRows(findings: Finding[], aiEnabled: boolean): CriterionRow[] {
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
          : AI_ONLY.has(criterion) && !aiEnabled
            ? 'non_evalue'
            : 'aucun_probleme_detecte',
      findings: list,
    };
  });
}

export async function auditUrl(url: string, outDir: string, llm: LlmClient | null): Promise<AuditReport> {
  const warnings: string[] = [];
  const collected = await collectPage(url, outDir);

  const findings: Finding[] = [
    ...axeToFindings(collected.violations, 'certain', 'axe'),
    ...axeToFindings(collected.incomplete, 'review', 'axe-review'),
    ...customFindings(collected.data),
  ];

  console.log({llm});
  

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
    criteria: buildCriteriaRows(findings, llm !== null),
    manualChecklist: MANUAL_CHECKLIST,
    warnings,
    screenshot: collected.screenshot,
  };
}
