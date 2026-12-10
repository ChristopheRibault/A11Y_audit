/** Lecture des résultats d'analyse dans les tests (spec 4.2). */
import type { Finding } from '../../../model/index.ts';
import type { SampleAnalysis, SamplePageOutcome } from '../../../sample/sample-detector.ts';

export function outcomeOf(analysis: SampleAnalysis, id: string): SamplePageOutcome {
  const outcome = analysis.pages[id];
  if (outcome === undefined) throw new Error(`Page absente de l'analyse : ${id}`);
  return outcome;
}

export function findingsOf(analysis: SampleAnalysis, id: string): Finding[] {
  return outcomeOf(analysis, id).result.findings;
}

export function ruleIdsOf(analysis: SampleAnalysis, id: string): string[] {
  return findingsOf(analysis, id).map((f) => f.ruleId);
}

/** Le seul constat de la page ; erreur s'il y en a zéro ou plusieurs. */
export function onlyFinding(analysis: SampleAnalysis, id: string): Finding {
  const findings = findingsOf(analysis, id);
  if (findings.length !== 1) {
    throw new Error(`Un constat attendu sur ${id}, ${findings.length} reçus.`);
  }
  return findings[0] as Finding;
}
