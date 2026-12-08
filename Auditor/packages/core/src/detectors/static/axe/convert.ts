import type { AxeResults, NodeResult, Result } from 'axe-core';
import {
  MAX_EXCERPT_LENGTH,
  type DetectorResult,
  type Finding,
  type Level,
} from '../../../model/index.ts';
import type { AxeRuleMapping } from './mapping.ts';

export const AXE_DETECTOR_ID = 'axe';

/** Partie des résultats d'axe utilisée par la conversion. */
export type AxeRawResults = Pick<AxeResults, 'testEngine' | 'violations' | 'incomplete'>;

export interface ConvertOptions {
  mapping: AxeRuleMapping;
  /** Éléments relevés au plus par règle et par type de résultat. */
  maxNodesPerRule: number;
  /** Version d'axe-core attendue (celle du détecteur). */
  expectedVersion: string;
  /** Règles dont les résultats « incomplete » deviennent des avertissements : règle → message. */
  incompleteAsWarning: Readonly<Record<string, string>>;
}

/** Cible d'une règle absente de la table : le critère `?` rend le travail de cartographie visible. */
const UNMAPPED: AxeRuleMapping[string] = [{ criterion: '?' }];
const NOT_CONCLUSIVE_TAGS = new Set(['best-practice', 'experimental']);

/** Une violation n'est certaine que pour une règle qui est une exigence (ni bonne pratique, ni expérimentale). */
function violationLevel(rule: Result): Level {
  return rule.tags.some((tag) => NOT_CONCLUSIVE_TAGS.has(tag)) ? 'review' : 'certain';
}

/** Cible axe (un niveau par iframe ou racine fantôme) → sélecteur lisible, niveaux joints par ` >> `. */
function selectorOf(node: NodeResult): string {
  return node.target.flat().join(' >> ');
}

function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function convertRule(rule: Result, level: Level, options: ConvertOptions): Finding[] {
  const kept = rule.nodes.slice(0, options.maxNodesPerRule);
  const message =
    rule.nodes.length > kept.length
      ? `${rule.help} (${rule.nodes.length} éléments concernés, ${kept.length} relevés)`
      : rule.help;
  const targets = options.mapping[rule.id] ?? UNMAPPED;

  return kept.flatMap((node) =>
    targets.map((target): Finding => ({
      criterion: target.criterion,
      ...(target.test !== undefined ? { test: target.test } : {}),
      detector: AXE_DETECTOR_ID,
      ruleId: rule.id,
      level,
      message,
      ...(node.failureSummary !== undefined ? { recommendation: node.failureSummary } : {}),
      helpUrl: rule.helpUrl,
      evidence: [
        {
          kind: 'element',
          selector: selectorOf(node),
          html: truncate(node.html, MAX_EXCERPT_LENGTH),
        },
      ],
    })),
  );
}

/** Avertissement pour un « incomplete » qui veut dire « pas pu regarder » : message et tous les sélecteurs. */
function incompleteWarning(rule: Result, message: string): string[] {
  return rule.nodes.length === 0 ? [] : [`${message} : ${rule.nodes.map(selectorOf).join(', ')}`];
}

/**
 * Résultats bruts d'axe-core → constats. Pure : même entrée, même sortie.
 * `violations` puis `incomplete`, dans l'ordre d'axe ; un constat par élément et par critère rattaché.
 * Les « incomplete » des règles de `incompleteAsWarning` deviennent des avertissements.
 */
export function axeResultsToDetectorResult(
  results: AxeRawResults,
  options: ConvertOptions,
): DetectorResult {
  const findings = [
    ...results.violations.flatMap((rule) => convertRule(rule, violationLevel(rule), options)),
    ...results.incomplete
      .filter((rule) => !(rule.id in options.incompleteAsWarning))
      .flatMap((rule) => convertRule(rule, 'review', options)),
  ];

  const warnings: string[] = results.incomplete.flatMap((rule) => {
    const message = options.incompleteAsWarning[rule.id];
    return message === undefined ? [] : incompleteWarning(rule, message);
  });
  const executed = results.testEngine.version;
  if (executed !== options.expectedVersion) {
    warnings.push(
      `Version d'axe-core inattendue : ${executed} exécutée dans la page, ${options.expectedVersion} attendue.`,
    );
  }

  return { findings, notApplicable: [], warnings };
}
