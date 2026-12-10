import { describe, expect, it } from 'vitest';
import { aggregatePage } from '../aggregate/index.ts';
import type { PageSnapshot } from '../collect/index.ts';
import type { Finding } from '../model/index.ts';
import type { CollectedData, PageAudit } from '../orchestrate/index.ts';
import { loadRgaaReferential } from '../referential/index.ts';
import type { SamplePageAudit } from './audit-sample.ts';
import type { PlannedPage } from './plan.ts';
import { runSampleAnalyses } from './run-analyses.ts';
import type { SampleAnalysis, SampleDetector, SamplePageData } from './sample-detector.ts';

const referential = loadRgaaReferential('4.1.2');

function snapshot(url: string): PageSnapshot {
  return {
    requestedUrl: url,
    finalUrl: `${url}?final`,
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
    warnings: [],
  };
}

const collectedOk = (data: unknown): CollectedData => ({
  ok: true,
  data,
  startedAt: '2026-12-10T10:00:05.000Z',
  durationMs: 42,
});

function page(
  id: string,
  planned: Omit<PlannedPage, 'url'> = {},
  /** `null` : aucun relevé (`collected` absent). */
  collected: Record<string, CollectedData> | null = { fake: collectedOk(`données ${id}`) },
): SamplePageAudit {
  const url = `https://exemple.fr/${id}`;
  const audit: PageAudit = {
    ok: true,
    snapshot: snapshot(url),
    runs: [],
    aggregation: aggregatePage([], referential),
    ...(collected === null ? {} : { collected }),
  };
  return { id, planned: { url, ...planned }, audit };
}

const failedPage: SamplePageAudit = {
  id: 'page-9',
  planned: { url: 'https://exemple.fr/absente' },
  audit: {
    ok: false,
    requestedUrl: 'https://exemple.fr/absente',
    error: { kind: 'http_status', status: 404, message: 'Réponse HTTP 404.' },
  },
};

const certain = (criterion: string): Finding => ({
  criterion,
  detector: 'fake',
  ruleId: 'regle',
  level: 'certain',
  message: 'Constat',
  evidence: [{ kind: 'element', selector: '#x' }],
});

function fakeDetector(analyze: (pages: SamplePageData<unknown>[]) => SampleAnalysis) {
  const received: SamplePageData<unknown>[][] = [];
  const detector: SampleDetector = {
    id: 'fake',
    version: '2.0.0',
    criteria: ['12.2', '12.4'],
    collect: () => Promise.resolve(null),
    analyze(pages) {
      received.push(pages);
      return analyze(pages);
    },
  };
  return { detector, received };
}

const emptyResult = { findings: [], notApplicable: [], warnings: [] };

function auditOf(result: SamplePageAudit) {
  if (!result.audit.ok) throw new Error('page non auditable');
  return result.audit;
}

describe('runSampleAnalyses (spec 4.2 §10)', () => {
  it('données transmises : id, adresse finale, type, ensemble (défaut « site »), données relevées', () => {
    const { detector, received } = fakeDetector(() => ({ pages: {}, warnings: [] }));
    runSampleAnalyses(
      [page('page-1', { type: 'accueil' }), page('page-2', { group: 'blog' })],
      [detector],
      referential,
    );
    expect(received).toEqual([
      [
        {
          id: 'page-1',
          url: 'https://exemple.fr/page-1?final',
          type: 'accueil',
          group: 'site',
          data: 'données page-1',
        },
        {
          id: 'page-2',
          url: 'https://exemple.fr/page-2?final',
          group: 'blog',
          data: 'données page-2',
        },
      ],
    ]);
  });

  it('une exécution ajoutée par page, couverture de la page, agrégation recalculée', () => {
    const { detector } = fakeDetector(() => ({
      pages: {
        'page-1': { criteria: ['12.2'], result: { ...emptyResult, findings: [certain('12.2')] } },
        'page-2': { criteria: ['12.2', '12.4'], result: emptyResult },
      },
      warnings: [],
    }));
    const { pages } = runSampleAnalyses([page('page-1'), page('page-2')], [detector], referential);
    const first = auditOf(pages[0] as SamplePageAudit);
    expect(first.runs).toEqual([
      {
        detector: 'fake',
        detectorVersion: '2.0.0',
        criteria: ['12.2'],
        startedAt: '2026-12-10T10:00:05.000Z',
        durationMs: 42,
        outcome: 'succeeded',
        result: { ...emptyResult, findings: [certain('12.2')] },
      },
    ]);
    expect(first.aggregation).toEqual(aggregatePage(first.runs, referential));
    const verdict = (id: string, criterion: string) =>
      auditOf(pages.find((p) => p.id === id) as SamplePageAudit).aggregation.verdicts.find(
        (v) => v.criterion === criterion,
      )?.proposedStatus;
    expect(verdict('page-1', '12.2')).toBe('non_conforme');
    expect(verdict('page-1', '12.4')).toBe('non_evalue');
    expect(verdict('page-2', '12.4')).toBe('aucun_probleme_detecte');
  });

  it('les exécutions déjà présentes sont gardées, la nouvelle est ajoutée à la fin', () => {
    const base = page('page-1');
    const existing = { ...auditOf(base) };
    const run = {
      detector: 'axe',
      detectorVersion: '4.14.1',
      criteria: ['1.1'],
      startedAt: '2026-12-10T10:00:01.000Z',
      durationMs: 1,
      outcome: 'succeeded' as const,
      result: emptyResult,
    };
    const withRun: SamplePageAudit = { ...base, audit: { ...existing, runs: [run] } };
    const { detector } = fakeDetector(() => ({ pages: {}, warnings: [] }));
    const { pages } = runSampleAnalyses([withRun], [detector], referential);
    expect(auditOf(pages[0] as SamplePageAudit).runs.map((r) => r.detector)).toEqual([
      'axe',
      'fake',
    ]);
  });

  it('relevé en échec : page exclue de l’analyse, exécution en échec avec tous les critères', () => {
    const failedCollect: CollectedData = {
      ok: false,
      message: 'Délai dépassé : 60 000 ms.',
      startedAt: '2026-12-10T10:00:05.000Z',
      durationMs: 60000,
    };
    const { detector, received } = fakeDetector(() => ({ pages: {}, warnings: [] }));
    const { pages } = runSampleAnalyses(
      [page('page-1'), page('page-2', {}, { fake: failedCollect })],
      [detector],
      referential,
    );
    expect(received[0]?.map((p) => p.id)).toEqual(['page-1']);
    expect(auditOf(pages[1] as SamplePageAudit).runs).toEqual([
      {
        detector: 'fake',
        detectorVersion: '2.0.0',
        criteria: ['12.2', '12.4'],
        startedAt: '2026-12-10T10:00:05.000Z',
        durationMs: 60000,
        outcome: 'failed',
        error: { message: 'Relevé impossible : Délai dépassé : 60 000 ms.' },
      },
    ]);
  });

  it('relevé absent (collecteur non exécuté) : exécution en échec', () => {
    const { detector } = fakeDetector(() => ({ pages: {}, warnings: [] }));
    const { pages } = runSampleAnalyses([page('page-1', {}, null)], [detector], referential);
    const [run] = auditOf(pages[0] as SamplePageAudit).runs;
    expect(run).toMatchObject({ outcome: 'failed', error: { message: 'Relevé absent.' } });
  });

  it('page non auditable : inchangée, jamais transmise', () => {
    const { detector, received } = fakeDetector(() => ({ pages: {}, warnings: [] }));
    const { pages } = runSampleAnalyses([page('page-1'), failedPage], [detector], referential);
    expect(pages[1]).toEqual(failedPage);
    expect(received[0]?.map((p) => p.id)).toEqual(['page-1']);
  });

  it('page absente du résultat de l’analyse : exécution réussie sans critère', () => {
    const { detector } = fakeDetector(() => ({ pages: {}, warnings: [] }));
    const { pages } = runSampleAnalyses([page('page-1')], [detector], referential);
    expect(auditOf(pages[0] as SamplePageAudit).runs[0]).toMatchObject({
      outcome: 'succeeded',
      criteria: [],
      result: emptyResult,
    });
  });

  it('analyse qui plante : exécution en échec sur chaque page relevée', () => {
    const { detector } = fakeDetector(() => {
      throw new Error('boum');
    });
    const { pages } = runSampleAnalyses([page('page-1'), page('page-2')], [detector], referential);
    for (const p of pages) {
      expect(auditOf(p).runs[0]).toMatchObject({
        outcome: 'failed',
        criteria: ['12.2', '12.4'],
        error: { message: 'Analyse impossible : boum' },
      });
    }
  });

  it('résultat invalide pour une page : son exécution en échec, les autres gardées', () => {
    const invalid = { ...certain('12.2'), evidence: [] };
    const { detector } = fakeDetector(() => ({
      pages: {
        'page-1': { criteria: ['12.2'], result: { ...emptyResult, findings: [invalid] } },
        'page-2': { criteria: ['12.2'], result: emptyResult },
      },
      warnings: [],
    }));
    const { pages } = runSampleAnalyses([page('page-1'), page('page-2')], [detector], referential);
    const [first, second] = pages.map((p) => auditOf(p).runs[0]);
    expect(first).toMatchObject({ outcome: 'failed', criteria: ['12.2', '12.4'] });
    expect(first?.outcome === 'failed' ? first.error.message : '').toMatch(/^Résultat invalide : /);
    expect(second).toMatchObject({ outcome: 'succeeded', criteria: ['12.2'] });
  });

  it('avertissements de l’analyse préfixés par l’id du détecteur', () => {
    const { detector } = fakeDetector(() => ({ pages: {}, warnings: ['un', 'deux'] }));
    expect(runSampleAnalyses([page('page-1')], [detector], referential).warnings).toEqual([
      'fake : un',
      'fake : deux',
    ]);
  });

  it('sans détecteur d’échantillon : pages inchangées', () => {
    const pages = [page('page-1'), failedPage];
    expect(runSampleAnalyses(pages, [], referential)).toEqual({ pages, warnings: [] });
  });
});
