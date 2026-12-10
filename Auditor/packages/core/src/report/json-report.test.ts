import { describe, expect, it } from 'vitest';
import { aggregatePage } from '../aggregate/index.ts';
import type { PageSnapshot } from '../collect/index.ts';
import type { DetectorRun, Finding } from '../model/index.ts';
import type { PageAudit } from '../orchestrate/index.ts';
import { loadRgaaReferential } from '../referential/index.ts';
import {
  JSON_REPORT_FORMAT,
  JSON_REPORT_FORMAT_VERSION,
  REPORT_NOTICE,
  buildJsonReport,
  type JsonReport,
} from './json-report.ts';

const referential = loadRgaaReferential('4.1.2');
const engine = { name: '@a11y-auditor/core', version: '0.0.0' };

const snapshot: PageSnapshot = {
  requestedUrl: 'http://127.0.0.1:4000/page.html',
  finalUrl: 'http://127.0.0.1:4000/page.html',
  status: 200,
  contentType: 'text/html',
  doctype: { name: 'html', publicId: '', systemId: '' },
  lang: 'fr',
  title: 'Page de test',
  dom: '<!DOCTYPE html><html lang="fr">…</html>',
  screenshot: new Uint8Array([137, 80, 78, 71]),
  viewport: { width: 1280, height: 800 },
  browser: { name: 'chromium', version: '159.0.8154.6' },
  collectedAt: '2026-12-08T10:00:00.000Z',
  durationMs: 1200,
  warnings: [
    'Inactivité réseau non atteinte après 5000 ms : du contenu chargé ensuite peut manquer.',
  ],
};

function finding(criterion: string, ruleId: string): Finding {
  return {
    criterion,
    detector: 'axe',
    ruleId,
    level: 'certain',
    message: `Message ${ruleId}`,
    evidence: [{ kind: 'element', selector: `#${ruleId}` }],
  };
}

const imageAlt = finding('1.1', 'image-alt');
const unmappedFinding = finding('?', 'target-size');

const runs: DetectorRun[] = [
  {
    detector: 'axe',
    detectorVersion: '4.14.1',
    criteria: ['1.1', '8.3'],
    startedAt: '2026-12-08T10:00:01.000Z',
    durationMs: 812,
    outcome: 'succeeded',
    result: {
      findings: [imageAlt, unmappedFinding],
      notApplicable: [],
      warnings: ['Avertissement du détecteur'],
    },
  },
  {
    detector: 'plante',
    detectorVersion: '1.0.0',
    criteria: ['8.5'],
    startedAt: '2026-12-08T10:00:02.000Z',
    durationMs: 3,
    outcome: 'failed',
    error: { message: 'Panne simulée' },
  },
];

const audited: PageAudit = {
  ok: true,
  snapshot,
  runs,
  aggregation: aggregatePage(runs, referential),
};

const notAuditable: PageAudit = {
  ok: false,
  requestedUrl: 'http://127.0.0.1:4000/absente.html',
  error: {
    kind: 'http_status',
    status: 404,
    message: 'La page a répondu par une erreur HTTP 404.',
  },
};

function successReport(report: JsonReport) {
  if (!('verdicts' in report)) throw new Error('Rapport d’échec inattendu');
  return report;
}

describe('buildJsonReport : en-têtes', () => {
  it.each([
    ['page auditée', audited],
    ['page non auditable', notAuditable],
  ])('%s : format, version, avertissement, moteur, version du RGAA', (_, audit) => {
    const report = buildJsonReport(audit, { engine, referential });
    expect(report).toMatchObject({
      format: JSON_REPORT_FORMAT,
      formatVersion: JSON_REPORT_FORMAT_VERSION,
      notice: REPORT_NOTICE,
      engine,
      rgaaVersion: '4.1.2',
    });
    expect(report.format).toBe('a11y-auditor/page-audit');
    expect(report.formatVersion).toBe(1);
    expect(report.notice).toContain('pas un audit officiel');
  });
});

describe('buildJsonReport : page auditée', () => {
  // Construit dans chaque test : une erreur fait échouer le test, pas le chargement du fichier.
  const report = () => successReport(buildJsonReport(audited, { engine, referential }));

  it('page : métadonnées de l’instantané, sans DOM ni capture', () => {
    const metadata = Object.fromEntries(
      Object.entries(snapshot).filter(([key]) => key !== 'dom' && key !== 'screenshot'),
    );
    expect(report().page).toEqual(metadata);
    expect(report().page).not.toHaveProperty('dom');
    expect(report().page).not.toHaveProperty('screenshot');
  });

  it('detectors : métadonnées et avertissements, sans constats ; erreur pour un échec', () => {
    expect(report().detectors).toEqual([
      {
        detector: 'axe',
        detectorVersion: '4.14.1',
        criteria: ['1.1', '8.3'],
        startedAt: '2026-12-08T10:00:01.000Z',
        durationMs: 812,
        outcome: 'succeeded',
        warnings: ['Avertissement du détecteur'],
      },
      {
        detector: 'plante',
        detectorVersion: '1.0.0',
        criteria: ['8.5'],
        startedAt: '2026-12-08T10:00:02.000Z',
        durationMs: 3,
        outcome: 'failed',
        warnings: [],
        error: { message: 'Panne simulée' },
      },
    ]);
  });

  it('verdicts : 106, ordre du référentiel, intitulé officiel, constats sous leur critère', () => {
    expect(report().verdicts.map((v) => v.criterion)).toEqual(
      referential.criteria.map((c) => c.id),
    );
    const v11 = report().verdicts[0];
    expect(v11).toEqual({
      criterion: '1.1',
      title: referential.get('1.1').title,
      proposedStatus: 'non_conforme',
      findings: [imageAlt],
      coveredBy: ['axe'],
      failedDetectors: [],
      notApplicableBy: [],
    });
    expect(report().verdicts.find((v) => v.criterion === '8.5')).toMatchObject({
      proposedStatus: 'non_evalue',
      failedDetectors: ['plante'],
    });
  });

  it('summary : nombre de verdicts par statut, somme 106', () => {
    expect(report().summary).toEqual({
      non_conforme: 1,
      a_verifier: 0,
      aucun_probleme_detecte: 1,
      non_applicable: 0,
      non_evalue: 104,
    });
    expect(Object.values(report().summary).reduce((a, b) => a + b, 0)).toBe(106);
  });

  it('unmapped et avertissements de l’agrégation', () => {
    expect(report().unmapped).toEqual([unmappedFinding]);
    expect(report().warnings).toEqual(audited.ok ? audited.aggregation.warnings : []);
  });

  it('chaque constat n’apparaît qu’une fois', () => {
    const text = JSON.stringify(report());
    expect(text.split('"#image-alt"')).toHaveLength(2);
  });

  it('aller-retour JSON identique (aucun undefined, aucune valeur non sérialisable)', () => {
    expect(JSON.parse(JSON.stringify(report()))).toEqual(report());
  });

  it('ordre des champs de premier niveau fixe', () => {
    expect(Object.keys(report())).toEqual([
      'format',
      'formatVersion',
      'notice',
      'engine',
      'rgaaVersion',
      'ai',
      'page',
      'detectors',
      'summary',
      'verdicts',
      'unmapped',
      'warnings',
    ]);
  });
});

describe('buildJsonReport : page non auditable', () => {
  const report = () => buildJsonReport(notAuditable, { engine, referential });

  it('page.requestedUrl et erreur ; ni detectors ni verdicts', () => {
    expect(report()).toMatchObject({
      page: { requestedUrl: 'http://127.0.0.1:4000/absente.html' },
      error: notAuditable.ok ? undefined : notAuditable.error,
    });
    expect(report()).not.toHaveProperty('detectors');
    expect(report()).not.toHaveProperty('verdicts');
    expect(Object.keys(report())).toEqual([
      'format',
      'formatVersion',
      'notice',
      'engine',
      'rgaaVersion',
      'ai',
      'page',
      'error',
    ]);
  });

  it('aller-retour JSON identique', () => {
    expect(JSON.parse(JSON.stringify(report()))).toEqual(report());
  });
});

// Étape 3.4 : usage de l'IA, en tête du rapport.
describe('buildJsonReport : bloc ai', () => {
  const ai = { provider: 'anthropic', model: 'claude-opus-5-5', spentUsd: 0.18, maxUsd: 1 };

  it.each([
    ['page auditée', audited],
    ['page non auditable', notAuditable],
  ])('%s : usage de l’IA repris tel quel', (_, audit) => {
    expect(buildJsonReport(audit, { engine, referential, ai }).ai).toEqual(ai);
  });

  it('sans IA (absent ou null) : ai vaut null', () => {
    expect(buildJsonReport(audited, { engine, referential }).ai).toBeNull();
    expect(buildJsonReport(audited, { engine, referential, ai: null }).ai).toBeNull();
  });

  it('le format reste en version 1 (ajout compatible)', () => {
    expect(buildJsonReport(audited, { engine, referential, ai }).formatVersion).toBe(1);
  });
});
