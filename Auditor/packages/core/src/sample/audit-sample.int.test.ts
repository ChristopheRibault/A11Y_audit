import type { BrowserContext } from 'playwright';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createMemoryArtifactStore } from '../artifacts/index.ts';
import { createAiTextDetectors } from '../detectors/ai/text/index.ts';
import { createSiteConsistencyDetector } from '../detectors/sample/site-consistency/index.ts';
import { createHtmlChecksDetector } from '../detectors/static/html-checks/index.ts';
import {
  createFakeLlmClient,
  createLlmBudget,
  createLlmGateway,
  type FakeLlmResponse,
} from '../llm/index.ts';
import type { Detector, DetectorContext, DetectorResult } from '../model/index.ts';
import { loadRgaaReferential } from '../referential/index.ts';
import { fixtureUrl, newGuardedContext } from '../test-support/browser/open-fixture.ts';
import { auditSample, type AuditSampleOptions } from './audit-sample.ts';
import type { AuditPlan } from './plan.ts';

const referential = loadRgaaReferential('4.1.2');
const EMPTY_RESULT: DetectorResult = { findings: [], notApplicable: [], warnings: [] };

async function guardedContext(): Promise<BrowserContext> {
  const { context } = await newGuardedContext();
  onTestFinished(() => context.close());
  return context;
}

/** Détecteur statique factice : enregistre les contextes reçus et exécute `behaviour`. */
function fakeDetector(
  id: string,
  behaviour: (ctx: DetectorContext) => Promise<DetectorResult> = () =>
    Promise.resolve(EMPTY_RESULT),
) {
  const calls: DetectorContext[] = [];
  const detector: Detector = {
    id,
    version: '1.0.0',
    kind: 'static',
    criteria: ['8.3'],
    run(ctx) {
      calls.push(ctx);
      return behaviour(ctx);
    },
  };
  return { detector, calls };
}

function plan(...paths: string[]): AuditPlan {
  return { pages: paths.map((path) => ({ url: fixtureUrl(path) })) };
}

async function run(
  auditPlan: AuditPlan,
  detectors: Detector[],
  options: Partial<AuditSampleOptions> = {},
) {
  const context = await guardedContext();
  return auditSample(context, auditPlan, {
    detectors,
    referential,
    collect: { settleMs: 0 },
    ...options,
  });
}

describe('auditSample : pages de l’échantillon', () => {
  it('pages dans l’ordre du plan ; une page absente enregistrée en échec, les autres auditées', async () => {
    const recorder = fakeDetector('factice');
    const progress: [number, number, string][] = [];
    const auditPlan: AuditPlan = {
      pages: [
        { url: fixtureUrl('sample/set-cookie.html'), label: 'Accueil', type: 'accueil' },
        { url: fixtureUrl('sample/absente.html') },
        { url: fixtureUrl('sample/next.html') },
      ],
    };
    const result = await run(auditPlan, [recorder.detector, createHtmlChecksDetector()], {
      onPage: (position, total, page) => progress.push([position, total, page.url]),
    });

    expect(result.plan).toEqual(auditPlan);
    expect(result.pages.map((p) => [p.id, p.planned, p.audit.ok])).toEqual([
      ['page-1', auditPlan.pages[0], true],
      ['page-2', auditPlan.pages[1], false],
      ['page-3', auditPlan.pages[2], true],
    ]);
    const missing = result.pages[1]?.audit;
    expect(missing?.ok === false ? missing.error.kind : '').toBe('http_status');
    expect(recorder.calls.map((ctx) => ctx.url)).toEqual([
      fixtureUrl('sample/set-cookie.html'),
      fixtureUrl('sample/next.html'),
    ]);
    expect(progress).toEqual(auditPlan.pages.map((page, i) => [i + 1, 3, page.url]));
    expect(result.aggregation).toMatchObject({ auditedPages: 2, failedPages: 1 });
    // Page absente : tout ce qui n'a pas de constat ailleurs reste non évalué.
    expect(result.aggregation.verdicts.find((v) => v.criterion === '8.1')?.proposedStatus).toBe(
      'non_evalue',
    );
    expect(result.warnings).toEqual([]);
  });

  it('un seul contexte : un cookie posé par une page est vu par la suivante', async () => {
    const cookies: string[] = [];
    const reader = fakeDetector('lecteur', async (ctx) => {
      cookies.push(await ctx.page.evaluate(() => document.cookie));
      return EMPTY_RESULT;
    });
    await run(plan('sample/set-cookie.html', 'sample/next.html'), [reader.detector]);
    expect(cookies).toEqual(['visite=1', 'visite=1']);
  });

  it('fichiers de preuve préfixés par l’identifiant de la page', async () => {
    const artifacts = createMemoryArtifactStore();
    const refs: string[] = [];
    const writer = fakeDetector('capture', async (ctx) => {
      refs.push(await ctx.artifacts.put('vue.png', new Uint8Array([1])));
      return EMPTY_RESULT;
    });
    await run(plan('sample/set-cookie.html', 'sample/next.html'), [writer.detector], { artifacts });
    expect(refs).toEqual(['page-1/capture/vue.png', 'page-2/capture/vue.png']);
    expect(Array.from(await artifacts.get('page-2/capture/vue.png'))).toEqual([1]);
  });

  it('deux pages qui aboutissent à la même adresse : gardées, avertissement', async () => {
    const result = await run(plan('__test/redirect?to=/sample/next.html', 'sample/next.html'), [
      fakeDetector('factice').detector,
    ]);
    expect(result.pages.map((p) => p.audit.ok)).toEqual([true, true]);
    expect(result.warnings).toEqual([
      `page-1 et page-2 aboutissent à la même adresse : ${fixtureUrl('sample/next.html')}`,
    ]);
  });
});

describe('auditSample : IA partagée par l’échantillon', () => {
  it('un seul plafond : épuisé sur la première page, les détecteurs IA de la suivante échouent', async () => {
    const judged = (id: string): FakeLlmResponse => ({
      text: JSON.stringify({
        items: [{ id, verdict: 'pertinent', reason: 'R.', suggestion: null }],
      }),
      inputTokens: 1000,
      outputTokens: 0,
    });
    const client = createFakeLlmClient({
      responses: [judged('img-1'), judged('lnk-1'), judged('page-title'), judged('fld-1')],
    });
    // 1 000 jetons à 1 000 $ le million : 1 $ dès le premier appel, plafond de 0,5 $.
    const gateway = createLlmGateway(client, {
      budget: createLlmBudget(0.5),
      pricing: { 'fake-model': { inputPerMTok: 1000, outputPerMTok: 0 } },
      sleep: () => Promise.resolve(),
    });
    const result = await run(
      plan('ai-text/page.html', 'ai-text/links-only.html'),
      createAiTextDetectors({ gateway }),
    );
    expect(client.requests).toHaveLength(1);
    const outcomes = result.pages.map((p) =>
      p.audit.ok ? p.audit.runs.map((r) => r.outcome) : [],
    );
    expect(outcomes).toEqual([
      ['succeeded', 'failed', 'failed', 'failed'],
      // Page 2 : pas d'image ni de champ, donc aucune demande pour eux ; lien et titre refusés.
      ['succeeded', 'failed', 'failed', 'succeeded'],
    ]);
  });
});

describe('auditSample : détecteur d’échantillon (étape 4.2)', () => {
  const SITE_PAGES = [
    { url: fixtureUrl('site/accueil.html'), type: 'accueil' as const },
    { url: fixtureUrl('site/rubrique-1.html') },
    { url: fixtureUrl('site/rubrique-2.html') },
    { url: fixtureUrl('site/rubrique-deplacee.html') },
    { url: fixtureUrl('site/sans-recherche.html') },
  ];

  /** Constats du détecteur d'échantillon, par page. */
  function siteRuleIds(result: Awaited<ReturnType<typeof run>>): Record<string, string[]> {
    return Object.fromEntries(
      result.pages.map((p) => [
        p.id,
        p.audit.ok
          ? p.audit.runs
              .filter((r) => r.detector === 'site-consistency')
              .flatMap((r) =>
                r.outcome === 'succeeded' ? r.result.findings.map((f) => f.ruleId) : ['ÉCHEC'],
              )
              .sort()
          : [],
      ]),
    );
  }

  it('petit site : pages saines sans constat ; défauts retrouvés sur leur page', async () => {
    const result = await run({ pages: SITE_PAGES }, [], {
      sampleDetectors: [createSiteConsistencyDetector()],
    });
    expect(siteRuleIds(result)).toEqual({
      'page-1': [],
      'page-2': [],
      'page-3': [],
      'page-4': [
        'label-inconsistent-across-pages',
        'navigation-moved',
        'sitemap-access-moved',
        'sitemap-access-order',
      ],
      'page-5': ['search-access-missing'],
    });
    const status = (criterion: string) =>
      result.aggregation.verdicts.find((v) => v.criterion === criterion)?.proposedStatus;
    expect(['11.3', '12.1', '12.2', '12.4', '12.5'].map(status)).toEqual([
      'a_verifier',
      'aucun_probleme_detecte',
      'a_verifier',
      'a_verifier',
      'a_verifier',
    ]);
    // Accueil : « non applicable » proposé pour le 12.2 (cas particulier officiel).
    const home = result.pages[0]?.audit;
    expect(
      home?.ok === true
        ? home.aggregation.verdicts.find((v) => v.criterion === '12.2')?.proposedStatus
        : undefined,
    ).toBe('non_applicable');
    expect(result.warnings).toEqual([]);
  });

  it('ensembles distincts : la page déplacée, seule dans son ensemble, n’est pas comparée', async () => {
    const result = await run(
      {
        pages: [
          { url: fixtureUrl('site/rubrique-1.html') },
          { url: fixtureUrl('site/rubrique-2.html') },
          { url: fixtureUrl('site/rubrique-deplacee.html'), group: 'archives' },
        ],
      },
      [],
      { sampleDetectors: [createSiteConsistencyDetector()] },
    );
    expect(siteRuleIds(result)['page-3']).toEqual([]);
    const moved = result.pages[2]?.audit;
    const covered =
      moved?.ok === true ? moved.runs.find((r) => r.detector === 'site-consistency')?.criteria : [];
    expect(covered).toEqual(['11.3', '12.1']);
  });

  it('sans détecteur d’échantillon : aucune exécution ajoutée', async () => {
    const result = await run({ pages: SITE_PAGES.slice(0, 2) }, []);
    expect(result.pages.every((p) => p.audit.ok && p.audit.runs.length === 0)).toBe(true);
  });
});
