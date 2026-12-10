import {
  aggregatePage,
  aggregateSample,
  buildSampleJsonReport,
  loadRgaaReferential,
  type DetectorRun,
  type Finding,
  type PageAudit,
  type PageSnapshot,
  type ReportAi,
  type SampleAudit,
  type SampleJsonReport,
} from '@a11y-auditor/core';
import { describe, expect, it } from 'vitest';
import { formatSampleSummary } from './sample-summary.ts';

const referential = loadRgaaReferential('4.1.2');
const engine = { name: '@a11y-auditor/core', version: '0.0.0' };

function snapshot(url: string, warnings: string[] = []): PageSnapshot {
  return {
    requestedUrl: url,
    finalUrl: url,
    status: 200,
    contentType: 'text/html',
    doctype: { name: 'html', publicId: '', systemId: '' },
    lang: 'fr',
    title: 'Titre',
    dom: '',
    screenshot: new Uint8Array(),
    viewport: { width: 1280, height: 800 },
    browser: { name: 'chromium', version: '159' },
    collectedAt: '2026-12-10T10:00:00.000Z',
    durationMs: 100,
    warnings,
  };
}

const imageAlt: Finding = {
  criterion: '1.1',
  detector: 'axe',
  ruleId: 'image-alt',
  level: 'certain',
  message: 'Image sans alternative',
  evidence: [{ kind: 'element', selector: '#img' }],
};

function axeRun(findings: Finding[], warnings: string[] = []): DetectorRun {
  return {
    detector: 'axe',
    detectorVersion: '4.14.1',
    criteria: ['1.1', '8.3'],
    startedAt: '2026-12-10T10:00:01.000Z',
    durationMs: 500,
    outcome: 'succeeded',
    result: { findings, notApplicable: [], warnings },
  };
}

const keyboardFailed: DetectorRun = {
  detector: 'keyboard',
  detectorVersion: '1.0.0',
  criteria: ['12.9'],
  startedAt: '2026-12-10T10:00:02.000Z',
  durationMs: 3,
  outcome: 'failed',
  error: { message: 'Page propre impossible : délai dépassé.' },
};

function audited(url: string, runs: DetectorRun[], warnings: string[] = []): PageAudit {
  return {
    ok: true,
    snapshot: snapshot(url, warnings),
    runs,
    aggregation: aggregatePage(runs, referential),
  };
}

function report(ai: ReportAi | null = null, contactFindings: Finding[] = []): SampleJsonReport {
  const pages = [
    {
      id: 'page-1',
      planned: { url: 'https://exemple.fr/', label: 'Accueil', type: 'accueil' as const },
      audit: audited(
        'https://exemple.fr/',
        [axeRun([imageAlt], ['règle ignorée'])],
        ['inactivité réseau non atteinte'],
      ),
    },
    {
      id: 'page-2',
      planned: { url: 'https://exemple.fr/contact' },
      audit: audited('https://exemple.fr/contact', [axeRun(contactFindings), keyboardFailed]),
    },
    {
      id: 'page-3',
      planned: { url: 'https://exemple.fr/absente' },
      audit: {
        ok: false,
        requestedUrl: 'https://exemple.fr/absente',
        error: { kind: 'http_status', status: 404, message: 'Réponse HTTP 404.' },
      } satisfies PageAudit,
    },
  ];
  const sample: SampleAudit = {
    plan: { pages: pages.map((p) => p.planned) },
    pages,
    aggregation: aggregateSample(
      pages.map((p) => ({ id: p.id, aggregation: p.audit.ok ? p.audit.aggregation : null })),
      referential,
    ),
    warnings: ['page-1 et page-2 aboutissent à la même adresse : https://exemple.fr/'],
  };
  return buildSampleJsonReport(sample, { engine, referential, ai });
}

describe('formatSampleSummary', () => {
  it('échantillon, critères et leurs pages, IA, une ligne par page, avertissements', () => {
    expect(formatSampleSummary(report(), { aiDisabled: '--no-ai' })).toBe(
      [
        "Pré-audit RGAA 4.1.2 d'un échantillon de 3 pages (2 auditées, 1 non auditable)",
        'Pré-audit automatique : propositions à valider par un auditeur, pas un audit officiel.',
        '',
        'Non conformes : 1   À vérifier : 0   Aucun problème détecté : 0   Non applicables : 0   Non évalués : 105',
        'Non conformes : 1.1 (page-1 ; 1 constat)',
        'À vérifier : aucun',
        'IA : désactivée (--no-ai).',
        '',
        'Pages :',
        '  page-1 « Accueil » https://exemple.fr/ : non conformes 1, à vérifier 0, aucun problème 1, non applicables 0, non évalués 104',
        '  page-2 https://exemple.fr/contact : non conformes 0, à vérifier 0, aucun problème 2, non applicables 0, non évalués 104',
        '  page-3 https://exemple.fr/absente : non auditable : Réponse HTTP 404.',
        '',
        'Avertissements :',
        '  - échantillon : page-1 et page-2 aboutissent à la même adresse : https://exemple.fr/',
        '  - page-1 collecte : inactivité réseau non atteinte',
        '  - page-1 axe : règle ignorée',
        '  - page-2 keyboard en échec : Page propre impossible : délai dépassé.',
        '',
      ].join('\n'),
    );
  });

  it('critère sur plusieurs pages : pages séparées par des virgules, constats au pluriel', () => {
    const text = formatSampleSummary(report(null, [imageAlt, imageAlt]));
    expect(text).toContain('Non conformes : 1.1 (page-1, page-2 ; 3 constats)');
  });

  it('sans raison de désactivation : « IA : non utilisée. »', () => {
    expect(formatSampleSummary(report())).toContain('\nIA : non utilisée.\n');
  });

  it('une seule page, toutes auditées : singulier, sans « non auditable »', () => {
    const one = report();
    const single = {
      ...one,
      sample: { ...one.sample, pageCount: 1, auditedPages: 1, failedPages: 0 },
    };
    expect(formatSampleSummary(single).split('\n')[0]).toBe(
      "Pré-audit RGAA 4.1.2 d'un échantillon de 1 page (1 auditée)",
    );
  });

  it('IA utilisée : dépense de tout l’échantillon', () => {
    const ai = { provider: 'anthropic', model: 'claude-opus-5-5', spentUsd: 0.42, maxUsd: 1.25 };
    expect(formatSampleSummary(report(ai))).toContain(
      'IA : anthropic claude-opus-5-5, 0,42 $ dépensés sur 1,25 $.',
    );
  });
});
