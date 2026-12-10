import { describe, expect, it } from 'vitest';
import { aggregatePage } from '../aggregate/index.ts';
import type { PageSnapshot } from '../collect/index.ts';
import type { DetectorRun, Finding } from '../model/index.ts';
import type { PageAudit } from '../orchestrate/index.ts';
import { loadRgaaReferential } from '../referential/index.ts';
import { aggregateSample, type SampleAudit } from '../sample/index.ts';
import { REPORT_NOTICE, buildJsonReport } from './json-report.ts';
import {
  SAMPLE_REPORT_FORMAT,
  SAMPLE_REPORT_FORMAT_VERSION,
  buildSampleJsonReport,
  type SampleJsonReport,
} from './sample-report.ts';

const referential = loadRgaaReferential('4.1.2');
const engine = { name: '@a11y-auditor/core', version: '0.0.0' };
const ai = { provider: 'anthropic', model: 'claude-opus-5-5', spentUsd: 0.21, maxUsd: 1 };

function snapshot(url: string, title: string): PageSnapshot {
  return {
    requestedUrl: url,
    finalUrl: url,
    status: 200,
    contentType: 'text/html',
    doctype: { name: 'html', publicId: '', systemId: '' },
    lang: 'fr',
    title,
    dom: '<!DOCTYPE html>…',
    screenshot: new Uint8Array([137, 80, 78, 71]),
    viewport: { width: 1280, height: 800 },
    browser: { name: 'chromium', version: '159' },
    collectedAt: '2026-12-10T10:00:00.000Z',
    durationMs: 900,
    warnings: [],
  };
}

function axeRun(findings: Finding[]): DetectorRun {
  return {
    detector: 'axe',
    detectorVersion: '4.14.1',
    criteria: ['1.1', '8.3'],
    startedAt: '2026-12-10T10:00:01.000Z',
    durationMs: 500,
    outcome: 'succeeded',
    result: { findings, notApplicable: [], warnings: [] },
  };
}

const imageAlt: Finding = {
  criterion: '1.1',
  detector: 'axe',
  ruleId: 'image-alt',
  level: 'certain',
  message: 'Image sans alternative',
  evidence: [{ kind: 'element', selector: '#unique-image-alt' }],
};

function audited(url: string, title: string, findings: Finding[]): PageAudit {
  const runs = [axeRun(findings)];
  return {
    ok: true,
    snapshot: snapshot(url, title),
    runs,
    aggregation: aggregatePage(runs, referential),
  };
}

const absent: PageAudit = {
  ok: false,
  requestedUrl: 'https://exemple.fr/absente',
  error: { kind: 'http_status', status: 404, message: 'Réponse HTTP 404.' },
};

function sampleAudit(): SampleAudit {
  const pages = [
    {
      id: 'page-1',
      planned: { url: 'https://exemple.fr/', label: 'Accueil', type: 'accueil' as const },
      audit: audited('https://exemple.fr/', 'Accueil', [imageAlt]),
    },
    {
      id: 'page-2',
      planned: { url: 'https://exemple.fr/contact' },
      audit: audited('https://exemple.fr/contact', 'Contact', []),
    },
    { id: 'page-3', planned: { url: 'https://exemple.fr/absente' }, audit: absent },
  ];
  return {
    plan: { pages: pages.map((p) => p.planned) },
    pages,
    aggregation: aggregateSample(
      pages.map((p) => ({ id: p.id, aggregation: p.audit.ok ? p.audit.aggregation : null })),
      referential,
    ),
    warnings: ['page-1 et page-2 aboutissent à la même adresse : https://exemple.fr/'],
  };
}

const report = (): SampleJsonReport =>
  buildSampleJsonReport(sampleAudit(), { engine, referential, ai });

describe('buildSampleJsonReport : en-tête', () => {
  it('format sample-audit version 1, avertissement, moteur, RGAA, IA', () => {
    expect(SAMPLE_REPORT_FORMAT).toBe('a11y-auditor/sample-audit');
    expect(SAMPLE_REPORT_FORMAT_VERSION).toBe(1);
    expect(report()).toMatchObject({
      format: 'a11y-auditor/sample-audit',
      formatVersion: 1,
      notice: REPORT_NOTICE,
      engine,
      rgaaVersion: '4.1.2',
      ai,
    });
  });

  it('sans IA : ai vaut null', () => {
    expect(buildSampleJsonReport(sampleAudit(), { engine, referential }).ai).toBeNull();
  });

  it('ordre des champs de premier niveau fixe', () => {
    expect(Object.keys(report())).toEqual([
      'format',
      'formatVersion',
      'notice',
      'engine',
      'rgaaVersion',
      'ai',
      'sample',
      'pages',
    ]);
  });
});

describe('buildSampleJsonReport : échantillon', () => {
  it('décomptes de pages, résumé et avertissements de l’échantillon', () => {
    const { sample } = report();
    expect(sample).toMatchObject({
      pageCount: 3,
      auditedPages: 2,
      failedPages: 1,
      summary: sampleAudit().aggregation.summary,
      warnings: ['page-1 et page-2 aboutissent à la même adresse : https://exemple.fr/'],
    });
    expect(Object.keys(sample)).toEqual([
      'pageCount',
      'auditedPages',
      'failedPages',
      'summary',
      'verdicts',
      'warnings',
    ]);
  });

  it('verdicts : 106, intitulé officiel, pages par statut, nombre de constats', () => {
    const { verdicts } = report().sample;
    expect(verdicts).toHaveLength(106);
    expect(verdicts[0]).toEqual({
      criterion: '1.1',
      title: referential.get('1.1').title,
      proposedStatus: 'non_conforme',
      pages: {
        non_conforme: ['page-1'],
        a_verifier: [],
        aucun_probleme_detecte: ['page-2'],
        non_applicable: [],
        non_evalue: ['page-3'],
      },
      findingCount: 1,
    });
    expect(Object.keys(verdicts[0] ?? {})).toEqual([
      'criterion',
      'title',
      'proposedStatus',
      'pages',
      'findingCount',
    ]);
  });
});

describe('buildSampleJsonReport : pages', () => {
  it('identifiant, libellé et type (null si absents), adresse demandée', () => {
    expect(
      report().pages.map(({ id, label, type, requestedUrl }) => [id, label, type, requestedUrl]),
    ).toEqual([
      ['page-1', 'Accueil', 'accueil', 'https://exemple.fr/'],
      ['page-2', null, null, 'https://exemple.fr/contact'],
      ['page-3', null, null, 'https://exemple.fr/absente'],
    ]);
  });

  it('page auditée : rapport de page sans son en-tête', () => {
    const page = sampleAudit().pages[0];
    if (page === undefined) throw new Error('page absente');
    const single = buildJsonReport(page.audit, { engine, referential });
    if (!('verdicts' in single)) throw new Error('rapport d’échec inattendu');
    const { page: meta, detectors, summary, verdicts, unmapped, warnings } = single;
    expect(report().pages[0]?.report).toEqual({
      page: meta,
      detectors,
      summary,
      verdicts,
      unmapped,
      warnings,
    });
    expect(Object.keys(report().pages[0]?.report ?? {})).toEqual([
      'page',
      'detectors',
      'summary',
      'verdicts',
      'unmapped',
      'warnings',
    ]);
  });

  it('page non auditable : son erreur seule', () => {
    expect(report().pages[2]?.report).toEqual({ error: absent.ok ? undefined : absent.error });
  });

  it('chaque constat n’apparaît qu’une fois ; aller-retour JSON identique', () => {
    const text = JSON.stringify(report());
    expect(text.split('#unique-image-alt')).toHaveLength(2);
    expect(JSON.parse(text)).toEqual(report());
  });
});
