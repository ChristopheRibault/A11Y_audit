import axe from 'axe-core';
import type { CriterionId, Detector } from '../../../model/index.ts';
import { compareCriterionIds } from '../../../referential/index.ts';
import { AXE_DETECTOR_ID, axeResultsToDetectorResult } from './convert.ts';
import { AXE_INCOMPLETE_AS_WARNING, AXE_RULE_CRITERIA, type AxeRuleMapping } from './mapping.ts';
import { runAxe } from './run-axe.ts';

const DEFAULT_MAX_NODES_PER_RULE = 10;

export interface AxeDetectorOptions {
  /** Éléments relevés au plus par règle et par type de résultat. Défaut : 10. */
  maxNodesPerRule?: number;
  /** Correspondance règle → critères. Défaut : `AXE_RULE_CRITERIA`. */
  mapping?: AxeRuleMapping;
}

/** Critères couverts par une table : cibles non indicatives, sans doublon ni `?`, dans l'ordre du référentiel. */
function coveredCriteria(mapping: AxeRuleMapping): CriterionId[] {
  const criteria = new Set(
    Object.values(mapping).flatMap((targets) =>
      targets.filter((target) => target.indicative !== true).map((target) => target.criterion),
    ),
  );
  criteria.delete('?');
  return [...criteria].sort(compareCriterionIds);
}

/** Détecteur axe-core : exécute axe dans la page vivante et convertit ses résultats en constats. */
export function createAxeDetector(options: AxeDetectorOptions = {}): Detector {
  const { maxNodesPerRule = DEFAULT_MAX_NODES_PER_RULE, mapping = AXE_RULE_CRITERIA } = options;
  return {
    id: AXE_DETECTOR_ID,
    version: axe.version,
    kind: 'static',
    criteria: coveredCriteria(mapping),
    async run({ page }) {
      const results = await runAxe(page);
      return axeResultsToDetectorResult(results, {
        mapping,
        maxNodesPerRule,
        expectedVersion: axe.version,
        incompleteAsWarning: AXE_INCOMPLETE_AS_WARNING,
      });
    },
  };
}
