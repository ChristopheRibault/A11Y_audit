import type { Result } from 'axe-core';
import { AXE_TO_RGAA } from './rgaa.js';
import type { Finding, Level, PageData } from './types.js';

const MAX_NODES_PER_RULE = 5;

/** Transforme les résultats axe-core en constats rattachés à un critère RGAA. */
export function axeToFindings(results: Result[], level: Level, prefix: string): Finding[] {
  const findings: Finding[] = [];
  let n = 0;
  for (const rule of results) {
    const criterion = AXE_TO_RGAA[rule.id] ?? '?';
    for (const node of rule.nodes.slice(0, MAX_NODES_PER_RULE)) {
      findings.push({
        id: `${prefix}-${++n}`,
        criterion,
        source: 'axe',
        level,
        status: level === 'certain' ? 'non_conforme' : 'a_verifier',
        message:
          `[${rule.id}] ${rule.help}` +
          (rule.nodes.length > MAX_NODES_PER_RULE
            ? ` (${rule.nodes.length} éléments concernés, ${MAX_NODES_PER_RULE} affichés)`
            : ''),
        selector: (node.target as unknown[]).flat().join(' '),
        html: node.html.length > 300 ? node.html.slice(0, 300) + '…' : node.html,
        recommendation: node.failureSummary ?? undefined,
        helpUrl: rule.helpUrl,
      });
    }
  }
  return findings;
}

/** Vérifications déterministes maison, complémentaires à axe-core. */
export function customFindings(data: PageData): Finding[] {
  const findings: Finding[] = [];
  if (!data.hasDoctype) {
    findings.push({
      id: 'custom-1',
      criterion: '8.1',
      source: 'custom',
      level: 'certain',
      status: 'non_conforme',
      message: 'La page n’a pas de déclaration de type de document (doctype).',
      recommendation: 'Ajouter <!DOCTYPE html> en toute première ligne du document.',
    });
  }
  for (const f of data.fields) {
    if (f.label.trim() === '' && f.placeholder.trim() !== '') {
      findings.push({
        id: `custom-${findings.length + 1}`,
        criterion: '11.1',
        source: 'custom',
        level: 'review',
        status: 'a_verifier',
        message: `Champ sans étiquette : seul un placeholder (« ${f.placeholder} ») est présent.`,
        selector: f.selector,
        reason:
          'axe-core accepte le placeholder comme nom accessible, mais le RGAA exige une étiquette (label, aria-label, aria-labelledby ou title). À confirmer avec le référentiel.',
        recommendation: 'Associer une étiquette visible au champ avec <label for="…">.',
      });
    }
  }
  return findings;
}
