import {
  aggregatePage,
  buildJsonReport,
  loadRgaaReferential,
  type AuditedPageReport,
  type DetectorRun,
  type Finding,
  type PageSnapshot,
  type ReportAi,
} from '@a11y-auditor/core';
import { describe, expect, it } from 'vitest';
import { formatSummary } from './summary.ts';

const referential = loadRgaaReferential('4.1.2');

const snapshot: PageSnapshot = {
  requestedUrl: 'http://exemple.test/',
  finalUrl: 'http://exemple.test/',
  status: 200,
  contentType: 'text/html',
  doctype: { name: 'html', publicId: '', systemId: '' },
  lang: 'fr',
  title: 'Accueil',
  dom: '',
  screenshot: new Uint8Array(),
  viewport: { width: 1280, height: 800 },
  browser: { name: 'chromium', version: '159' },
  collectedAt: '2026-12-08T10:00:00.000Z',
  durationMs: 100,
  warnings: [],
};

function finding(criterion: string, ruleId: string, level: Finding['level'] = 'certain'): Finding {
  return {
    criterion,
    detector: 'axe',
    ruleId,
    level,
    message: ruleId,
    evidence: [{ kind: 'element', selector: `#${ruleId}` }],
  };
}

function axeRun(findings: Finding[], warnings: string[] = []): DetectorRun {
  return {
    detector: 'axe',
    detectorVersion: '4.14.1',
    criteria: ['1.1', '8.3', '9.1'],
    startedAt: '2026-12-08T10:00:01.000Z',
    durationMs: 812,
    outcome: 'succeeded',
    result: { findings, notApplicable: [], warnings },
  };
}

function report(
  runs: DetectorRun[],
  page: Partial<PageSnapshot> = {},
  ai: ReportAi | null = null,
): AuditedPageReport {
  const built = buildJsonReport(
    {
      ok: true,
      snapshot: { ...snapshot, ...page },
      runs,
      aggregation: aggregatePage(runs, referential),
    },
    { engine: { name: '@a11y-auditor/core', version: '0.0.0' }, referential, ai },
  );
  if (!('verdicts' in built)) throw new Error('Rapport d’échec inattendu');
  return built;
}

describe('formatSummary', () => {
  it('en-tête, rappel, décomptes, listes et détecteurs', () => {
    const text = formatSummary(
      report([
        axeRun([
          finding('1.1', 'image-alt'),
          finding('1.1', 'role-img-alt'),
          finding('8.3', 'html-has-lang'),
          finding('9.1', 'heading-order', 'review'),
          finding('?', 'target-size'),
        ]),
      ]),
    );
    expect(text).toBe(
      [
        'Pré-audit RGAA 4.1.2 : http://exemple.test/ (« Accueil »)',
        'Pré-audit automatique : propositions à valider par un auditeur, pas un audit officiel.',
        '',
        'Non conformes : 2   À vérifier : 1   Aucun problème détecté : 0   Non applicables : 0   Non évalués : 103',
        'Non conformes : 1.1 (2 constats), 8.3 (1 constat)',
        'À vérifier : 9.1 (1 constat)',
        'Constats non rattachés : 1',
        'IA : non utilisée.',
        'Détecteurs : axe 4.14.1, réussi (812 ms)',
        '',
      ].join('\n'),
    );
  });

  it('redirection : URL demandée → URL finale', () => {
    const text = formatSummary(
      report([axeRun([])], {
        requestedUrl: 'http://exemple.test/',
        finalUrl: 'https://exemple.test/accueil',
      }),
    );
    expect(text).toContain(
      'Pré-audit RGAA 4.1.2 : http://exemple.test/ → https://exemple.test/accueil (',
    );
  });

  it.each([
    ['absent', null],
    ['vide', ''],
  ])('titre %s : « sans titre »', (_, title) => {
    expect(formatSummary(report([axeRun([])], { title }))).toContain('(sans titre)');
  });

  it('détecteur en échec : message d’erreur, détecteurs séparés par « ; »', () => {
    const failed: DetectorRun = {
      detector: 'plante',
      detectorVersion: '1.0.0',
      criteria: ['8.5'],
      startedAt: '2026-12-08T10:00:02.000Z',
      durationMs: 3,
      outcome: 'failed',
      error: { message: 'Panne simulée' },
    };
    expect(formatSummary(report([axeRun([]), failed]))).toContain(
      'Détecteurs : axe 4.14.1, réussi (812 ms) ; plante 1.0.0, en échec : Panne simulée (3 ms)',
    );
  });

  it('avertissements de la collecte, des détecteurs et de l’agrégation, à la fin', () => {
    const text = formatSummary(
      report([axeRun([finding('14.1', 'document-title')], ['version inattendue'])], {
        warnings: ['inactivité réseau non atteinte'],
      }),
    );
    expect(
      text.endsWith(
        [
          '',
          'Avertissements :',
          '  - collecte : inactivité réseau non atteinte',
          '  - axe : version inattendue',
          '  - agrégation : Constat du détecteur « axe » sur le critère 14.1, absent du référentiel RGAA 4.1.2 : classé non rattaché.',
          '',
        ].join('\n'),
      ),
    ).toBe(true);
  });

  it('aucun avertissement : pas de section', () => {
    expect(formatSummary(report([axeRun([])]))).not.toContain('Avertissements');
  });

  // Étape 3.4 : usage de l'IA.
  it.each([
    [{ spentUsd: 0.18, maxUsd: 1 }, 'IA : anthropic claude-opus-5-5, 0,18 $ dépensés sur 1 $.'],
    [{ spentUsd: 0, maxUsd: 0.5 }, 'IA : anthropic claude-opus-5-5, 0 $ dépensés sur 0,5 $.'],
    [
      { spentUsd: 0.003456, maxUsd: 2 },
      'IA : anthropic claude-opus-5-5, 0,0035 $ dépensés sur 2 $.',
    ],
  ])('IA utilisée %j : fournisseur, modèle, dépense et plafond', (amounts, line) => {
    const ai = { provider: 'anthropic', model: 'claude-opus-5-5', ...amounts };
    const text = formatSummary(report([axeRun([])], {}, ai));
    expect(text).toContain(`Constats non rattachés : 0\n${line}\nDétecteurs : `);
  });

  it.each([
    ['--no-ai', 'IA : désactivée (--no-ai).'],
    ['aucun fournisseur configuré', 'IA : désactivée (aucun fournisseur configuré).'],
  ])('IA désactivée (%s) : la raison', (aiDisabled, line) => {
    expect(formatSummary(report([axeRun([])]), { aiDisabled })).toContain(`\n${line}\n`);
  });
});
