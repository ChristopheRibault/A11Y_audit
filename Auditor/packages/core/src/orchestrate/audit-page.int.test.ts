import type { BrowserContext } from 'playwright';
import { describe, expect, it, onTestFinished } from 'vitest';
import { createAxeDetector } from '../detectors/static/axe/axe-detector.ts';
import { createMemoryArtifactStore } from '../artifacts/index.ts';
import type { Detector, DetectorContext, DetectorResult, DetectorRun } from '../model/index.ts';
import { loadRgaaReferential } from '../referential/index.ts';
import { fixtureUrl, newGuardedContext } from '../test-support/browser/open-fixture.ts';
import { auditPage, type AuditPageOptions, type PageAudit } from './audit-page.ts';

const referential = loadRgaaReferential('4.1.2');
const HEALTHY = 'axe/healthy.html';
const EMPTY_RESULT: DetectorResult = { findings: [], notApplicable: [], warnings: [] };

async function guardedContext(): Promise<BrowserContext> {
  const { context } = await newGuardedContext();
  onTestFinished(() => context.close());
  return context;
}

/** Détecteur factice : enregistre les contextes reçus et exécute `behaviour`. */
function fakeDetector(
  id: string,
  behaviour: (ctx: DetectorContext) => Promise<DetectorResult> = () =>
    Promise.resolve(EMPTY_RESULT),
  criteria: Detector['criteria'] = ['8.3'],
  kind: Detector['kind'] = 'static',
) {
  const calls: DetectorContext[] = [];
  const detector: Detector = {
    id,
    version: '1.0.0',
    kind,
    criteria,
    run(ctx) {
      calls.push(ctx);
      return behaviour(ctx);
    },
  };
  return { detector, calls };
}

async function audit(
  path: string,
  detectors: readonly Detector[],
  options: Partial<AuditPageOptions> = {},
): Promise<{ context: BrowserContext; result: PageAudit }> {
  const context = await guardedContext();
  const result = await auditPage(context, fixtureUrl(path), {
    detectors,
    referential,
    collect: { settleMs: 0 },
    ...options,
  });
  return { context, result };
}

function succeededAudit(result: PageAudit): Extract<PageAudit, { ok: true }> {
  if (!result.ok) throw new Error(`Audit en échec : ${result.error.message}`);
  return result;
}

function runOf(result: PageAudit, detector: string): DetectorRun {
  const run = succeededAudit(result).runs.find((r) => r.detector === detector);
  if (run === undefined) throw new Error(`Aucune exécution pour ${detector}`);
  return run;
}

describe('auditPage : exécution réussie', () => {
  it('collecte, exécute le détecteur et agrège', async () => {
    const { detector } = fakeDetector('factice');
    const { result } = await audit(HEALTHY, [detector]);
    const audited = succeededAudit(result);
    expect(audited.snapshot.title).toBe('axe : page saine');
    expect(audited.runs).toHaveLength(1);
    expect(audited.runs[0]).toMatchObject({
      detector: 'factice',
      detectorVersion: '1.0.0',
      criteria: ['8.3'],
      outcome: 'succeeded',
      result: EMPTY_RESULT,
    });
    expect(audited.aggregation.verdicts).toHaveLength(106);
    expect(audited.aggregation.verdicts.find((v) => v.criterion === '8.3')?.proposedStatus).toBe(
      'aucun_probleme_detecte',
    );
  });

  it('startedAt au format ISO, durationMs entier positif ou nul', async () => {
    const { detector } = fakeDetector('factice');
    const { result } = await audit(HEALTHY, [detector]);
    const run = runOf(result, 'factice');
    expect(new Date(run.startedAt).toISOString()).toBe(run.startedAt);
    expect(Number.isInteger(run.durationMs)).toBe(true);
    expect(run.durationMs).toBeGreaterThanOrEqual(0);
  });

  it('la couverture enregistrée est celle du détecteur au moment de l’exécution', async () => {
    const { detector } = fakeDetector('factice', undefined, ['1.1', '8.5']);
    const { result } = await audit(HEALTHY, [detector]);
    expect(runOf(result, 'factice').criteria).toEqual(['1.1', '8.5']);
  });

  // Étape 1.7 : le contexte porte aussi l'instantané du collecteur.
  it('le détecteur reçoit l’URL finale (après redirection), la page vivante et l’instantané', async () => {
    const { detector, calls } = fakeDetector('factice', async ({ page }) => {
      expect(await page.title()).toBe('axe : page saine');
      return EMPTY_RESULT;
    });
    const { result } = await audit(`__test/redirect?to=/${HEALTHY}`, [detector]);
    expect(succeededAudit(result).runs[0]?.outcome).toBe('succeeded');
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toBe(fixtureUrl(HEALTHY));
    expect(calls[0]?.snapshot).toBe(succeededAudit(result).snapshot);
    expect(calls[0]?.snapshot).toMatchObject({
      finalUrl: fixtureUrl(HEALTHY),
      title: 'axe : page saine',
    });
  });

  it('les détecteurs s’exécutent l’un après l’autre, dans l’ordre reçu', async () => {
    const order: string[] = [];
    const slow = fakeDetector('lent', async () => {
      order.push('lent:début');
      await new Promise((resolve) => setTimeout(resolve, 50));
      order.push('lent:fin');
      return EMPTY_RESULT;
    });
    const fast = fakeDetector('rapide', () => {
      order.push('rapide');
      return Promise.resolve(EMPTY_RESULT);
    });
    const { result } = await audit(HEALTHY, [slow.detector, fast.detector]);
    expect(succeededAudit(result).runs.map((r) => r.detector)).toEqual(['lent', 'rapide']);
    expect(order).toEqual(['lent:début', 'lent:fin', 'rapide']);
  });

  it('page fermée à la fin, contexte encore ouvert', async () => {
    const { detector, calls } = fakeDetector('factice');
    const { context } = await audit(HEALTHY, [detector]);
    expect(calls[0]?.page.isClosed()).toBe(true);
    expect(context.pages()).toEqual([]);
    const page = await context.newPage();
    await page.close();
  });

  it('avec le vrai détecteur axe : 1.1 non conforme sur la page « images »', async () => {
    const { result } = await audit('axe/images.html', [createAxeDetector()]);
    const audited = succeededAudit(result);
    expect(audited.runs[0]).toMatchObject({ detector: 'axe', outcome: 'succeeded' });
    expect(audited.aggregation.verdicts.find((v) => v.criterion === '1.1')?.proposedStatus).toBe(
      'non_conforme',
    );
  });
});

describe('auditPage : isolation des détecteurs', () => {
  it('un détecteur qui plante est enregistré en échec ; les suivants s’exécutent', async () => {
    const first = fakeDetector('premier', undefined, ['8.3']);
    const crashing = fakeDetector('plante', () => Promise.reject(new Error('Panne simulée')), [
      '8.5',
    ]);
    const last = fakeDetector('dernier', undefined, ['8.1']);
    const { result } = await audit(HEALTHY, [first.detector, crashing.detector, last.detector]);
    const audited = succeededAudit(result);

    expect(audited.runs.map((r) => [r.detector, r.outcome])).toEqual([
      ['premier', 'succeeded'],
      ['plante', 'failed'],
      ['dernier', 'succeeded'],
    ]);
    expect(runOf(result, 'plante')).toMatchObject({
      outcome: 'failed',
      error: { message: 'Panne simulée' },
      criteria: ['8.5'],
    });
    expect(last.calls).toHaveLength(1);
    expect(audited.aggregation.verdicts.find((v) => v.criterion === '8.5')?.proposedStatus).toBe(
      'non_evalue',
    );
  });

  it('un détecteur qui lève une erreur de façon synchrone est aussi isolé', async () => {
    const throwing: Detector = {
      id: 'synchrone',
      version: '1.0.0',
      kind: 'static',
      criteria: ['8.5'],
      run() {
        throw new Error('Erreur synchrone');
      },
    };
    const { result } = await audit(HEALTHY, [throwing]);
    expect(runOf(result, 'synchrone')).toMatchObject({
      outcome: 'failed',
      error: { message: 'Erreur synchrone' },
    });
  });

  it('un détecteur qui ne répond pas est arrêté par le délai', async () => {
    const hanging = fakeDetector('bloque', () => new Promise<DetectorResult>(() => {}));
    const after = fakeDetector('apres');
    const { result } = await audit(HEALTHY, [hanging.detector, after.detector], {
      detectorTimeoutMs: 200,
    });
    const run = runOf(result, 'bloque');
    expect(run.outcome).toBe('failed');
    expect(run.outcome === 'failed' ? run.error.message : '').toMatch(/^Délai dépassé/);
    expect(runOf(result, 'apres').outcome).toBe('succeeded');
  });

  // Étape 3.4 : délai propre d'un détecteur (IA : 150 s).
  it('délai propre court : le détecteur est arrêté à son délai, pas à celui de l’audit', async () => {
    const hanging = fakeDetector('bloque', () => new Promise<DetectorResult>(() => {}));
    const own: Detector = { ...hanging.detector, timeoutMs: 200 };
    const { result } = await audit(HEALTHY, [own], { detectorTimeoutMs: 3_000 });
    const run = runOf(result, 'bloque');
    expect(run.outcome === 'failed' ? run.error.message : '').toBe('Délai dépassé : 200 ms.');
  });

  it('délai propre long : il remplace celui de l’audit', async () => {
    const slow = fakeDetector(
      'lent',
      () =>
        new Promise<DetectorResult>((resolve) => {
          setTimeout(() => {
            resolve(EMPTY_RESULT);
          }, 400);
        }),
    );
    const own: Detector = { ...slow.detector, timeoutMs: 5_000 };
    const { result } = await audit(HEALTHY, [own], { detectorTimeoutMs: 100 });
    expect(runOf(result, 'lent').outcome).toBe('succeeded');
  });

  it('sans délai propre : délai de l’audit, détecteur par détecteur', async () => {
    const hanging = fakeDetector('bloque', () => new Promise<DetectorResult>(() => {}));
    const own: Detector = { ...fakeDetector('propre').detector, timeoutMs: 5_000 };
    const { result } = await audit(HEALTHY, [own, hanging.detector], { detectorTimeoutMs: 150 });
    const run = runOf(result, 'bloque');
    expect(run.outcome === 'failed' ? run.error.message : '').toBe('Délai dépassé : 150 ms.');
  });

  it('un résultat invalide est enregistré en échec et n’atteint pas l’agrégation', async () => {
    const invalid = fakeDetector(
      'invalide',
      () =>
        Promise.resolve({
          findings: [
            {
              criterion: '1.1',
              detector: 'invalide',
              ruleId: 'sans-preuve',
              level: 'certain',
              message: 'Constat sans preuve',
              evidence: [],
            },
          ],
          notApplicable: [],
          warnings: [],
        } as DetectorResult),
      ['1.1'],
    );
    const { result } = await audit(HEALTHY, [invalid.detector]);
    const run = runOf(result, 'invalide');
    expect(run.outcome).toBe('failed');
    expect(run.outcome === 'failed' ? run.error.message : '').toMatch(/^Résultat invalide/);
    const verdict = succeededAudit(result).aggregation.verdicts.find((v) => v.criterion === '1.1');
    expect(verdict?.findings).toEqual([]);
    expect(verdict?.proposedStatus).toBe('non_evalue');
  });

  it('page fermée même quand un détecteur plante', async () => {
    const crashing = fakeDetector('plante', () => Promise.reject(new Error('Panne simulée')));
    const { context } = await audit(HEALTHY, [crashing.detector]);
    expect(context.pages()).toEqual([]);
  });
});

/** Détecteur dynamique factice. */
function fakeDynamic(
  id: string,
  behaviour?: (ctx: DetectorContext) => Promise<DetectorResult>,
  criteria: Detector['criteria'] = ['12.9'],
) {
  return fakeDetector(id, behaviour, criteria, 'dynamic');
}

const STATE = 'orchestrate/state.html';

describe('auditPage : détecteurs dynamiques (étape 2.1)', () => {
  it('les statiques d’abord, puis les dynamiques, chacun dans l’ordre reçu', async () => {
    const order: string[] = [];
    const track = (id: string) => () => {
      order.push(id);
      return Promise.resolve(EMPTY_RESULT);
    };
    const { result } = await audit(HEALTHY, [
      fakeDynamic('dyn1', track('dyn1')).detector,
      fakeDetector('stat1', track('stat1')).detector,
      fakeDynamic('dyn2', track('dyn2')).detector,
      fakeDetector('stat2', track('stat2')).detector,
    ]);
    expect(order).toEqual(['stat1', 'stat2', 'dyn1', 'dyn2']);
    expect(succeededAudit(result).runs.map((r) => r.detector)).toEqual([
      'stat1',
      'stat2',
      'dyn1',
      'dyn2',
    ]);
  });

  it('un statique reçoit la page du collecteur ; un dynamique, une autre page, chargée à l’URL finale', async () => {
    const seen: { url: string; readyState: string }[] = [];
    const stat1 = fakeDetector('stat1');
    const stat2 = fakeDetector('stat2');
    const dyn = fakeDynamic('dyn', async ({ page }) => {
      seen.push({ url: page.url(), readyState: await page.evaluate(() => document.readyState) });
      return EMPTY_RESULT;
    });
    const { result } = await audit(`__test/redirect?to=/${HEALTHY}`, [
      dyn.detector,
      stat1.detector,
      stat2.detector,
    ]);
    expect(stat1.calls[0]?.page).toBe(stat2.calls[0]?.page);
    expect(dyn.calls[0]?.page).not.toBe(stat1.calls[0]?.page);
    expect(seen).toEqual([{ url: fixtureUrl(HEALTHY), readyState: 'complete' }]);
    expect(dyn.calls[0]?.url).toBe(fixtureUrl(HEALTHY));
    expect(dyn.calls[0]?.snapshot).toBe(succeededAudit(result).snapshot);
  });

  it('page propre : ce qu’un dynamique fait à sa page ne se voit pas dans la page du suivant', async () => {
    const messy = fakeDynamic('desordre', async ({ page }) => {
      await page.focus('#champ');
      await page.evaluate(() => {
        window.scrollTo(0, 2000);
        document.getElementById('fin')?.remove();
      });
      await page.setViewportSize({ width: 320, height: 480 });
      return EMPTY_RESULT;
    });
    const states: unknown[] = [];
    const observer = fakeDynamic('observateur', async ({ page }) => {
      states.push({
        viewport: page.viewportSize(),
        ...(await page.evaluate(() => ({
          focus: document.activeElement?.localName,
          scrollY: window.scrollY,
          fin: document.getElementById('fin') !== null,
        }))),
      });
      return EMPTY_RESULT;
    });
    await audit(STATE, [messy.detector, observer.detector]);
    expect(states).toEqual([
      { viewport: { width: 1280, height: 800 }, focus: 'body', scrollY: 0, fin: true },
    ]);
  });

  it('la page d’un dynamique est fermée après lui : réussite, plantage, délai dépassé', async () => {
    const ok = fakeDynamic('reussit');
    const crash = fakeDynamic('plante', () => Promise.reject(new Error('Panne simulée')));
    const hang = fakeDynamic('bloque', () => new Promise<DetectorResult>(() => {}));
    // Le témoin, exécuté ensuite, relève pendant l'audit si les pages des précédents sont fermées.
    let closedBefore: boolean[] = [];
    const witness = fakeDynamic('temoin', ({ page }) => {
      closedBefore = [ok, crash, hang].map(({ calls }) => calls[0]?.page.isClosed() ?? false);
      expect(page.isClosed()).toBe(false);
      return Promise.resolve(EMPTY_RESULT);
    });
    const { context, result } = await audit(
      HEALTHY,
      [ok.detector, crash.detector, hang.detector, witness.detector],
      { detectorTimeoutMs: 300 },
    );
    expect(succeededAudit(result).runs.map((r) => r.outcome)).toEqual([
      'succeeded',
      'failed',
      'failed',
      'succeeded',
    ]);
    expect(closedBefore).toEqual([true, true, true]);
    expect(context.pages()).toEqual([]);
  });

  it('page propre impossible : exécution en échec, les détecteurs suivants s’exécutent', async () => {
    const stat = fakeDetector('stat');
    const first = fakeDynamic('dyn1');
    const second = fakeDynamic('dyn2');
    const id = `once-${crypto.randomUUID()}`;
    const { context, result } = await audit(`__test/once/${id}/${HEALTHY}`, [
      first.detector,
      second.detector,
      stat.detector,
    ]);
    expect(runOf(result, 'stat').outcome).toBe('succeeded');
    for (const detector of ['dyn1', 'dyn2']) {
      const run = runOf(result, detector);
      expect(run.outcome).toBe('failed');
      expect(run.outcome === 'failed' ? run.error.message : '').toBe(
        'Page propre impossible : La page a répondu par une erreur HTTP 503.',
      );
    }
    // Le détecteur n'est pas appelé sans page propre.
    expect(first.calls).toEqual([]);
    expect(second.calls).toEqual([]);
    expect(context.pages()).toEqual([]);
  });
});

describe('auditPage : fichiers de preuve (étape 2.1)', () => {
  it('une capture enregistrée par un dynamique est citée en preuve et retrouvée dans l’entrepôt', async () => {
    const artifacts = createMemoryArtifactStore();
    let png = new Uint8Array();
    const capturing = fakeDynamic('capture', async ({ page, artifacts: store }) => {
      png = new Uint8Array(await page.screenshot());
      const ref = await store.put('piege.png', png);
      return {
        findings: [
          {
            criterion: '12.9',
            detector: 'capture',
            ruleId: 'piege',
            level: 'certain',
            message: 'Piège simulé',
            evidence: [
              { kind: 'element', selector: '#champ' },
              { kind: 'screenshot', ref },
            ],
          },
        ],
        notApplicable: [],
        warnings: [],
      };
    });
    const { result } = await audit(STATE, [capturing.detector], { artifacts });
    const verdict = succeededAudit(result).aggregation.verdicts.find((v) => v.criterion === '12.9');
    expect(verdict?.findings[0]?.evidence[1]).toEqual({
      kind: 'screenshot',
      ref: 'capture/piege.png',
    });
    expect(png.length).toBeGreaterThan(0);
    expect(await artifacts.get('capture/piege.png')).toEqual(png);
  });

  it('chaque détecteur, statique ou dynamique, écrit sous son id : pas de collision', async () => {
    const artifacts = createMemoryArtifactStore();
    const write =
      (value: number) =>
      async ({ artifacts: store }: DetectorContext) => {
        await store.put('a.bin', new Uint8Array([value]));
        return EMPTY_RESULT;
      };
    const { result } = await audit(
      HEALTHY,
      [fakeDetector('stat', write(1)).detector, fakeDynamic('dyn', write(2)).detector],
      { artifacts },
    );
    expect(succeededAudit(result).runs.map((r) => r.outcome)).toEqual(['succeeded', 'succeeded']);
    expect(await artifacts.get('stat/a.bin')).toEqual(new Uint8Array([1]));
    expect(await artifacts.get('dyn/a.bin')).toEqual(new Uint8Array([2]));
  });

  it('sans entrepôt fourni : un détecteur peut quand même enregistrer et relire (mémoire)', async () => {
    const roundTrip = fakeDetector('aller-retour', async ({ artifacts: store }) => {
      const ref = await store.put('x.bin', new Uint8Array([3]));
      expect(await store.get(ref)).toEqual(new Uint8Array([3]));
      return EMPTY_RESULT;
    });
    const { result } = await audit(HEALTHY, [roundTrip.detector]);
    expect(runOf(result, 'aller-retour').outcome).toBe('succeeded');
  });
});

describe('auditPage : erreurs', () => {
  it('id de détecteur hors du format des clés de fichiers : erreur, aucune page ouverte', async () => {
    const context = await guardedContext();
    const good = fakeDetector('valide');
    const bad = fakeDetector('Mon Détecteur');
    await expect(
      auditPage(context, fixtureUrl(HEALTHY), {
        detectors: [good.detector, bad.detector],
        referential,
      }),
    ).rejects.toThrow(/Mon Détecteur/);
    expect(context.pages()).toEqual([]);
    // Refus avant la collecte : même le détecteur valide placé avant n'a pas été exécuté.
    expect(good.calls).toEqual([]);
    expect(bad.calls).toEqual([]);
  });

  it('collecte en échec (404) : ok false, aucun détecteur appelé', async () => {
    const { detector, calls } = fakeDetector('factice');
    const { context, result } = await audit('axe/absente.html', [detector]);
    expect(result).toMatchObject({
      ok: false,
      requestedUrl: fixtureUrl('axe/absente.html'),
      error: { kind: 'http_status', status: 404 },
    });
    expect(Object.keys(result)).toEqual(['ok', 'requestedUrl', 'error']);
    expect(calls).toEqual([]);
    expect(context.pages()).toEqual([]);
  });

  it('deux détecteurs de même id : erreur, aucune page ouverte', async () => {
    const context = await guardedContext();
    const a = fakeDetector('double');
    const b = fakeDetector('double');
    await expect(
      auditPage(context, fixtureUrl(HEALTHY), { detectors: [a.detector, b.detector], referential }),
    ).rejects.toThrow(/double/);
    expect(context.pages()).toEqual([]);
    expect(a.calls).toEqual([]);
  });
});

describe('auditPage : relevés des détecteurs d’échantillon (étape 4.2)', () => {
  it('relevé après les détecteurs, sur la page du collecteur ; données rendues par identifiant', async () => {
    const order: string[] = [];
    const recorder = fakeDetector('statique', () => {
      order.push('statique');
      return Promise.resolve(EMPTY_RESULT);
    });
    const dynamic = fakeDetector(
      'dynamique',
      () => {
        order.push('dynamique');
        return Promise.resolve(EMPTY_RESULT);
      },
      ['12.9'],
      'dynamic',
    );
    let collectorPage: unknown;
    const { result } = await audit(HEALTHY, [dynamic.detector, recorder.detector], {
      collectors: [
        {
          id: 'releve',
          async collect(ctx) {
            order.push('relevé');
            collectorPage = ctx.page;
            return { titre: await ctx.page.title(), url: ctx.url };
          },
        },
      ],
    });
    const audited = succeededAudit(result);
    expect(order).toEqual(['statique', 'dynamique', 'relevé']);
    expect(collectorPage).toBe(recorder.calls[0]?.page);
    expect(audited.collected?.['releve']).toMatchObject({
      ok: true,
      data: { titre: audited.snapshot.title, url: audited.snapshot.finalUrl },
      durationMs: expect.any(Number) as number,
      startedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/) as string,
    });
    // Un relevé n'est pas un détecteur : aucune exécution, agrégation inchangée.
    expect(audited.runs.map((r) => r.detector)).toEqual(['statique', 'dynamique']);
  });

  it('relevé qui plante : échec enregistré, l’audit continue', async () => {
    const { result } = await audit(HEALTHY, [], {
      collectors: [
        { id: 'casse', collect: () => Promise.reject(new Error('boum')) },
        { id: 'sain', collect: () => Promise.resolve(1) },
      ],
    });
    const audited = succeededAudit(result);
    expect(audited.collected?.['casse']).toMatchObject({ ok: false, message: 'boum' });
    expect(audited.collected?.['sain']).toMatchObject({ ok: true, data: 1 });
  });

  it('relevé trop long : délai propre, échec enregistré', async () => {
    const { result } = await audit(HEALTHY, [], {
      collectors: [{ id: 'lent', timeoutMs: 50, collect: () => new Promise(() => undefined) }],
    });
    expect(succeededAudit(result).collected?.['lent']).toMatchObject({
      ok: false,
      message: 'Délai dépassé : 50 ms.',
    });
  });

  it('sans relevé demandé : aucune propriété collected', async () => {
    const { result } = await audit(HEALTHY, []);
    expect(succeededAudit(result)).not.toHaveProperty('collected');
  });

  it('identifiant de relevé invalide ou déjà pris par un détecteur : refusé avant la collecte', async () => {
    const context = await guardedContext();
    const options = (id: string) => ({
      detectors: [fakeDetector('axe').detector],
      referential,
      collectors: [{ id, collect: () => Promise.resolve(null) }],
    });
    await expect(auditPage(context, fixtureUrl(HEALTHY), options('Relevé'))).rejects.toThrow(
      /Identifiant de détecteur invalide/,
    );
    await expect(auditPage(context, fixtureUrl(HEALTHY), options('axe'))).rejects.toThrow(
      /même identifiant/,
    );
  });

  // Étape 4.3 : `snapshot` range le DOM et la capture de la page dans l'entrepôt (`page-n/snapshot/…`).
  it('identifiant « snapshot » réservé, pour un détecteur comme pour un relevé : refusé avant la collecte', async () => {
    const context = await guardedContext();
    await expect(
      auditPage(context, fixtureUrl(HEALTHY), {
        detectors: [fakeDetector('snapshot').detector],
        referential,
      }),
    ).rejects.toThrow('Identifiant de détecteur réservé : « snapshot ».');
    await expect(
      auditPage(context, fixtureUrl(HEALTHY), {
        detectors: [fakeDetector('axe').detector],
        referential,
        collectors: [{ id: 'snapshot', collect: () => Promise.resolve(null) }],
      }),
    ).rejects.toThrow('Identifiant de détecteur réservé : « snapshot ».');
  });
});
