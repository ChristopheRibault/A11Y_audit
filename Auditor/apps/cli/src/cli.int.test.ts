import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  createFakeLlmClient,
  openSqliteAuditRepository,
  type FakeLlmClient,
  type FakeLlmResponse,
  type LlmClientConfig,
} from '@a11y-auditor/core';
import { fixtureUrl, newGuardedContext } from '@a11y-auditor/core/testing';
import { describe, expect, it, onTestFinished } from 'vitest';
import { EXIT_CODE, runCli, type CliDeps } from './cli.ts';

/**
 * Sorties capturées et contexte de test (garde-fou réseau du harnais), dont on compte les fermetures.
 * Environnement vide par défaut : une clé d'API présente sur la machine ne déclenche aucun appel.
 */
function harness(openContext?: CliDeps['openContext'], extra: Omit<CliDeps, 'openContext'> = {}) {
  const out = { stdout: '', stderr: '' };
  const state = { opened: 0, closed: 0 };
  const deps: CliDeps = {
    env: {},
    homeDir: '/inexistant',
    ...extra,
    openContext:
      openContext ??
      (async () => {
        state.opened++;
        const { context } = await newGuardedContext();
        return {
          context,
          close: async () => {
            state.closed++;
            await context.close();
          },
        };
      }),
  };
  const io = {
    stdout: (text: string) => void (out.stdout += text),
    stderr: (text: string) => void (out.stderr += text),
  };
  const run = (...argv: string[]) => runCli(argv, io, deps);
  return { out, state, run };
}

describe('runCli : audit d’une page', () => {
  it('résumé texte : non-conformités, rappel « pas un audit officiel », détecteurs ; code 0', async () => {
    const { out, state, run } = harness();
    const code = await run(fixtureUrl('axe/images.html'));
    expect(code).toBe(EXIT_CODE.ok);
    expect(out.stdout).toContain('Pré-audit RGAA 4.1.2 : ');
    expect(out.stdout).toContain(fixtureUrl('axe/images.html'));
    expect(out.stdout).toContain('« axe : images sans alternative »');
    expect(out.stdout).toContain('pas un audit officiel');
    // Étape 1.7 : html-checks couvre 8.1 ; dom-inventory propose « non applicable » pour les cadres
    // (2.1, 2.2) et les tableaux (5.1 à 5.8), absents de la page.
    // Étape 1.8 : nu-html trouve trois alternatives manquantes, invalides en HTML (8.2 non conforme).
    // Étape 2.2 : keyboard couvre 12.9, sans piège sur cette page (aucun problème détecté : 25 → 26).
    // Étape 2.3 : skip-link ne trouve aucun lien d'évitement (12.7 : aucun problème → à vérifier).
    // Étape 2.4 : reflow couvre 10.11, sans débordement à 320 px (non évalués : 68 → 67).
    // Étape 2.5 : focus-visible couvre 10.7 ; bouton image et zone de carte au style natif (67 → 66).
    // Étape 2.6 : text-zoom et text-spacing (10.4, 10.12, déjà couverts par axe) : rien ne déborde.
    // Étape 2.7 : new-window (13.2) et orientation (13.9) : rien à signaler (non évalués : 66 → 64) ;
    // autoplay (4.10, déjà couvert par axe) : aucun son.
    expect(out.stdout).toContain(
      'Non conformes : 2   À vérifier : 1   Aucun problème détecté : 29   Non applicables : 10   Non évalués : 64',
    );
    expect(out.stdout).toContain('Non conformes : 1.1 (6 constats), 8.2 (3 constats)');
    expect(out.stdout).toContain('À vérifier : 12.7 (1 constat)');
    expect(out.stdout).toContain('Constats non rattachés : 0');
    expect(out.stdout).toMatch(
      /Détecteurs : axe 4\.14\.1, réussi \(\d+ ms\) ; html-checks 1\.0\.0, réussi \(\d+ ms\) ; nu-html 26\.11\.28, réussi \(\d+ ms\) ; dom-inventory 1\.0\.0, réussi \(\d+ ms\) ; keyboard 1\.0\.0, réussi \(\d+ ms\) ; skip-link 1\.0\.0, réussi \(\d+ ms\) ; reflow 1\.0\.0, réussi \(\d+ ms\) ; focus-visible 1\.1\.0, réussi \(\d+ ms\) ; text-zoom 1\.1\.0, réussi \(\d+ ms\) ; text-spacing 1\.1\.0, réussi \(\d+ ms\) ; new-window 1\.0\.0, réussi \(\d+ ms\) ; orientation 1\.0\.0, réussi \(\d+ ms\) ; autoplay 1\.0\.0, réussi \(\d+ ms\)/,
    );
    // Étape 3.4 : sans fournisseur configuré, IA désactivée, dit sur la sortie d'erreur et dans le résumé.
    expect(out.stderr).toContain(
      'IA désactivée : aucun fournisseur configuré (A11Y_LLM_PROVIDER ou ANTHROPIC_API_KEY).',
    );
    expect(out.stdout).toContain('IA : désactivée (aucun fournisseur configuré).');
    expect(state).toEqual({ opened: 1, closed: 1 });
  });

  it('--json : la sortie standard est le rapport JSON seul ; code 0', async () => {
    const { out, state, run } = harness();
    const code = await run(fixtureUrl('axe/images.html'), '--json');
    expect(code).toBe(EXIT_CODE.ok);
    const report = JSON.parse(out.stdout) as Record<string, unknown>;
    expect(report).toMatchObject({ format: 'a11y-auditor/page-audit', formatVersion: 1 });
    expect(report['verdicts']).toHaveLength(106);
    expect(out.stdout.endsWith('\n')).toBe(true);
    expect(out.stdout).toContain('\n  "format"');
    expect(state).toEqual({ opened: 1, closed: 1 });
  });
});

/** Dossier temporaire du système, supprimé à la fin du test. */
async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'a11y-cli-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

describe('runCli : --out (captures, étape 2.2)', () => {
  it('capture du piège écrite dans le dossier, créé s’il n’existe pas ; référence relative', async () => {
    const out = join(await temporaryDir(), 'captures');
    const { out: io, run } = harness();
    const code = await run(fixtureUrl('keyboard/trap.html'), '--json', '--out', out);
    expect(code).toBe(EXIT_CODE.ok);
    const png = await readFile(join(out, 'keyboard', 'piege.png'));
    expect(Array.from(png.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(io.stdout).toContain('"ref": "keyboard/piege.png"');
  });

  it('dossier existant et vide : accepté', async () => {
    const out = await temporaryDir();
    const { run } = harness();
    expect(await run(fixtureUrl('keyboard/trap.html'), `--out=${out}`)).toBe(EXIT_CODE.ok);
    expect(await readdir(out)).toEqual(['keyboard']);
  });

  it('dossier non vide : code 2, aucun navigateur, rien d’écrit', async () => {
    const out = await temporaryDir();
    await writeFile(join(out, 'ancien.txt'), 'x');
    const { out: io, state, run } = harness();
    expect(await run(fixtureUrl('keyboard/trap.html'), '--out', out)).toBe(EXIT_CODE.usage);
    expect(io.stderr).toContain(`Le dossier de sortie n'est pas vide : ${out}`);
    expect(state.opened).toBe(0);
    expect(await readdir(out)).toEqual(['ancien.txt']);
  });

  it('--out désigne un fichier : code 2, aucun navigateur', async () => {
    const file = join(await temporaryDir(), 'fichier.txt');
    await writeFile(file, 'x');
    const { out: io, state, run } = harness();
    expect(await run(fixtureUrl('keyboard/trap.html'), '--out', file)).toBe(EXIT_CODE.usage);
    expect(io.stderr).toContain(`Le chemin de sortie n'est pas un dossier : ${file}`);
    expect(state.opened).toBe(0);
  });

  it('sans --out : aucun dossier créé', async () => {
    const parent = await temporaryDir();
    await mkdir(join(parent, 'temoin'));
    const { run } = harness();
    expect(await run(fixtureUrl('keyboard/trap.html'))).toBe(EXIT_CODE.ok);
    expect(await readdir(parent)).toEqual(['temoin']);
    expect(existsSync(join(process.cwd(), 'keyboard'))).toBe(false);
  });
});

describe('runCli : page non auditable', () => {
  it('résumé texte : code 1, message d’erreur sur la sortie d’erreur', async () => {
    const { out, state, run } = harness();
    const code = await run(fixtureUrl('axe/absente.html'));
    expect(code).toBe(EXIT_CODE.notAuditable);
    expect(out.stdout).toBe('');
    expect(out.stderr).toContain('404');
    expect(state).toEqual({ opened: 1, closed: 1 });
  });

  it('--json : code 1, rapport d’échec sur la sortie standard', async () => {
    const { out, run } = harness();
    const code = await run(fixtureUrl('axe/absente.html'), '--json');
    expect(code).toBe(EXIT_CODE.notAuditable);
    expect(JSON.parse(out.stdout)).toMatchObject({
      format: 'a11y-auditor/page-audit',
      error: { kind: 'http_status', status: 404 },
    });
  });
});

describe('runCli : usage et erreurs imprévues', () => {
  it('--help : aide sur la sortie standard, code 0, aucun navigateur', async () => {
    const { out, state, run } = harness();
    expect(await run('--help')).toBe(EXIT_CODE.ok);
    expect(out.stdout).toContain('a11y-audit <url>');
    expect(out.stdout).toContain('--json');
    expect(out.stdout).toContain('--out <dossier>');
    expect(out.stdout).toContain('--plan <fichier.json>');
    expect(out.stdout).toContain('<url> [<url>…]');
    expect(out.stdout).toContain('--no-ai');
    expect(out.stdout).toContain('--ai-budget <dollars>');
    expect(out.stdout).toContain('--no-cache');
    expect(out.stdout).toContain('A11Y_LLM_PROVIDER');
    expect(out.stdout).toContain('ANTHROPIC_API_KEY');
    expect(state.opened).toBe(0);
  });

  it('usage incorrect : code 2, message sur la sortie d’erreur, aucun navigateur', async () => {
    const { out, state, run } = harness();
    expect(await run()).toBe(EXIT_CODE.usage);
    expect(out.stdout).toBe('');
    expect(out.stderr).toMatch(/URL/);
    expect(out.stderr).toContain('--help');
    expect(state.opened).toBe(0);
  });

  it('navigateur introuvable : code 3, message citant pnpm setup:browsers', async () => {
    const { out, run } = harness(() =>
      Promise.reject(new Error("browserType.launch: Executable doesn't exist at /chemin/chrome")),
    );
    expect(await run(fixtureUrl('axe/images.html'))).toBe(EXIT_CODE.unexpected);
    expect(out.stdout).toBe('');
    expect(out.stderr).toContain('pnpm setup:browsers');
  });
});

describe('runCli : IA (étape 3.4)', () => {
  const PAGE = 'ai-text/page.html';
  const KEY = 'sk-secret-0123456789';

  function judged(...items: [string, string][]): FakeLlmResponse {
    return {
      text: JSON.stringify({
        items: items.map(([id, verdict]) => ({ id, verdict, reason: 'R.', suggestion: null })),
      }),
      inputTokens: 1000,
      outputTokens: 500,
    };
  }

  /** Fournisseur compatible OpenAI configuré par l'environnement ; client factice, sans réseau. */
  async function aiHarness(env: Record<string, string> = {}) {
    const configs: LlmClientConfig[] = [];
    const clients: FakeLlmClient[] = [];
    const cacheDir = await temporaryDir();
    const io = harness(undefined, {
      env: {
        A11Y_LLM_PROVIDER: 'openai-compatible',
        A11Y_LLM_BASE_URL: 'http://127.0.0.1:9/v1',
        A11Y_LLM_MODEL: 'mini',
        A11Y_LLM_API_KEY: KEY,
        A11Y_LLM_PRICE_INPUT: '1',
        A11Y_LLM_PRICE_OUTPUT: '2',
        A11Y_LLM_CACHE_DIR: cacheDir,
        ...env,
      },
      createLlmClient(config) {
        configs.push(config);
        const client = createFakeLlmClient({
          model: 'mini',
          responses: [
            judged(['img-1', 'pertinent']),
            judged(['lnk-1', 'non_pertinent'], ['lnk-2', 'pertinent']),
            judged(['page-title', 'non_pertinent']),
            judged(['fld-1', 'pertinent']),
          ],
        });
        clients.push(client);
        return client;
      },
    });
    return { ...io, configs, clients, cacheDir };
  }

  it('fournisseur configuré : quatre détecteurs IA en dernier, constats, bloc ai du rapport JSON', async () => {
    const { out, run, configs, clients } = await aiHarness();
    expect(await run(fixtureUrl(PAGE), '--json')).toBe(EXIT_CODE.ok);
    expect(configs).toEqual([
      {
        provider: 'openai-compatible',
        baseUrl: 'http://127.0.0.1:9/v1',
        model: 'mini',
        apiKey: KEY,
      },
    ]);
    expect(clients[0]?.requests).toHaveLength(4);
    const report = JSON.parse(out.stdout) as {
      ai: { spentUsd: number } | null;
      detectors: { detector: string; detectorVersion: string; outcome: string }[];
      verdicts: { criterion: string; proposedStatus: string; findings: { ruleId: string }[] }[];
    };
    // 4 appels × (1 000 jetons à 1 $ + 500 jetons à 2 $) par million = 0,008 $.
    expect(report.ai).toMatchObject({ provider: 'fake', model: 'mini', maxUsd: 1 });
    expect(Object.keys(report.ai ?? {})).toEqual(['provider', 'model', 'spentUsd', 'maxUsd']);
    expect(report.ai?.spentUsd).toBeCloseTo(0.008, 10);
    expect(report.detectors.slice(-4)).toEqual([
      expect.objectContaining({
        detector: 'ai-image-alt',
        detectorVersion: '1.1.0/fake/mini',
        outcome: 'succeeded',
      }),
      expect.objectContaining({ detector: 'ai-link', outcome: 'succeeded' }),
      expect.objectContaining({ detector: 'ai-page-title', outcome: 'succeeded' }),
      expect.objectContaining({ detector: 'ai-field-label', outcome: 'succeeded' }),
    ]);
    const verdict = (criterion: string) => report.verdicts.find((v) => v.criterion === criterion);
    expect(verdict('6.1')?.findings.map((f) => f.ruleId)).toContain('ai-link-not-explicit');
    expect(verdict('8.6')).toMatchObject({ proposedStatus: 'a_verifier' });
    expect(verdict('1.3')?.findings.filter((f) => f.ruleId.startsWith('ai-'))).toEqual([]);
    expect(out.stdout).not.toContain(KEY);
  });

  it('résumé : ligne IA avec le plafond de --ai-budget', async () => {
    const { out, run } = await aiHarness();
    expect(await run(fixtureUrl(PAGE), '--ai-budget', '2')).toBe(EXIT_CODE.ok);
    expect(out.stdout).toContain('IA : fake mini, 0,008 $ dépensés sur 2 $.');
    expect(out.stderr).not.toContain('IA désactivée');
  });

  it('--no-ai : aucun client créé, détecteurs IA absents, critères non évalués', async () => {
    const { out, run, configs } = await aiHarness();
    expect(await run(fixtureUrl(PAGE), '--no-ai', '--json')).toBe(EXIT_CODE.ok);
    expect(configs).toEqual([]);
    expect(out.stderr).toContain('IA désactivée (--no-ai).');
    const report = JSON.parse(out.stdout) as {
      ai: unknown;
      detectors: { detector: string }[];
      verdicts: { criterion: string; proposedStatus: string }[];
    };
    expect(report.ai).toBeNull();
    expect(report.detectors.map((d) => d.detector).filter((id) => id.startsWith('ai-'))).toEqual(
      [],
    );
    expect(report.verdicts.find((v) => v.criterion === '8.6')?.proposedStatus).toBe('non_evalue');
  });

  it('--no-cache : rien d’écrit dans le dossier du cache ; avec cache : réponses écrites', async () => {
    const withoutCache = await aiHarness();
    await withoutCache.run(fixtureUrl(PAGE), '--no-cache');
    expect(await readdir(withoutCache.cacheDir)).toEqual([]);

    const withCache = await aiHarness();
    await withCache.run(fixtureUrl(PAGE));
    expect((await readdir(withCache.cacheDir)).length).toBeGreaterThan(0);
  });

  it('configuration invalide : code 2 avant d’ouvrir le navigateur, message sans la clé', async () => {
    const { out, state, run } = harness(undefined, {
      env: { A11Y_LLM_PROVIDER: 'gpt', A11Y_LLM_API_KEY: KEY },
    });
    expect(await run(fixtureUrl(PAGE))).toBe(EXIT_CODE.usage);
    expect(state.opened).toBe(0);
    expect(out.stderr).toContain('Configuration LLM invalide');
    expect(out.stderr).toContain('--help');
    expect(out.stderr).not.toContain(KEY);
  });

  it('prix illisible : code 2, aucun navigateur', async () => {
    const { out, state, run } = await aiHarness({ A11Y_LLM_PRICE_INPUT: 'abc' });
    expect(await run(fixtureUrl(PAGE))).toBe(EXIT_CODE.usage);
    expect(state.opened).toBe(0);
    expect(out.stderr).toContain('A11Y_LLM_PRICE_INPUT : nombre positif ou nul attendu');
  });

  it('--ai-budget invalide : code 2, aucun navigateur', async () => {
    const { out, state, run } = await aiHarness();
    expect(await run(fixtureUrl(PAGE), '--ai-budget', 'beaucoup')).toBe(EXIT_CODE.usage);
    expect(state.opened).toBe(0);
    expect(out.stderr).toContain('--ai-budget');
  });
});

describe('runCli : échantillon de pages (étape 4.1)', () => {
  /** Plan écrit dans un dossier temporaire ; `content` brut ou objet sérialisé. */
  async function planFile(content: unknown): Promise<string> {
    const path = join(await temporaryDir(), 'plan.json');
    await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content));
    return path;
  }

  it('plusieurs adresses --json : rapport d’échantillon, page absente enregistrée ; code 0', async () => {
    const { out, state, run } = harness();
    const code = await run(
      fixtureUrl('sample/next.html'),
      fixtureUrl('sample/absente.html'),
      '--json',
    );
    expect(code).toBe(EXIT_CODE.ok);
    const report = JSON.parse(out.stdout) as {
      format: string;
      sample: { pageCount: number; auditedPages: number; failedPages: number; verdicts: unknown[] };
      pages: { id: string; requestedUrl: string; report: Record<string, unknown> }[];
    };
    expect(report.format).toBe('a11y-auditor/sample-audit');
    expect(report.sample).toMatchObject({ pageCount: 2, auditedPages: 1, failedPages: 1 });
    expect(report.sample.verdicts).toHaveLength(106);
    expect(report.pages.map((p) => [p.id, p.requestedUrl])).toEqual([
      ['page-1', fixtureUrl('sample/next.html')],
      ['page-2', fixtureUrl('sample/absente.html')],
    ]);
    expect(report.pages[1]?.report).toHaveProperty('error');
    // Étape 4.2 : détecteur d'échantillon, exécuté sur la page auditée seulement, en dernier.
    const detectors = (report.pages[0]?.report['detectors'] ?? []) as { detector: string }[];
    expect(detectors.at(-1)).toMatchObject({ detector: 'site-consistency', outcome: 'succeeded' });
    expect(out.stderr).toContain(`Page 1/2 : ${fixtureUrl('sample/next.html')}`);
    expect(out.stderr).toContain(`Page 2/2 : ${fixtureUrl('sample/absente.html')}`);
    expect(state).toEqual({ opened: 1, closed: 1 });
  });

  it('--plan : libellés dans le résumé ; captures rangées par page avec --out', async () => {
    const out = join(await temporaryDir(), 'captures');
    const plan = await planFile({
      pages: [
        { url: fixtureUrl('keyboard/trap.html'), label: 'Piège', type: 'autre' },
        { url: fixtureUrl('sample/absente.html'), label: 'Absente' },
      ],
    });
    const { out: io, run } = harness();
    expect(await run('--plan', plan, '--out', out)).toBe(EXIT_CODE.ok);
    expect(io.stdout).toContain("d'un échantillon de 2 pages (1 auditée, 1 non auditable)");
    expect(io.stdout).toContain(
      `  page-1 « Piège » ${fixtureUrl('keyboard/trap.html')} : non conformes `,
    );
    expect(io.stdout).toContain(
      `  page-2 « Absente » ${fixtureUrl('sample/absente.html')} : non auditable : `,
    );
    expect(io.stdout).toMatch(/Non conformes : .*12\.9 \(page-1 ; \d+ constats?\)/);
    const png = await readFile(join(out, 'page-1', 'keyboard', 'piege.png'));
    expect(Array.from(png.subarray(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('aucune page auditable : code 1, rapport JSON quand même ; plafond IA par défaut selon le nombre de pages', async () => {
    const urls = [1, 2, 3, 4, 5].map((n) => fixtureUrl(`sample/absente-${n}.html`));
    const { out, run } = harness(undefined, {
      env: {
        A11Y_LLM_PROVIDER: 'openai-compatible',
        A11Y_LLM_BASE_URL: 'http://127.0.0.1:9/v1',
        A11Y_LLM_MODEL: 'mini',
        A11Y_LLM_PRICE_INPUT: '0',
        A11Y_LLM_PRICE_OUTPUT: '0',
      },
      createLlmClient: () => createFakeLlmClient({ model: 'mini', responses: [] }),
    });
    expect(await run(...urls, '--json', '--no-cache')).toBe(EXIT_CODE.notAuditable);
    const report = JSON.parse(out.stdout) as {
      ai: { maxUsd: number; spentUsd: number };
      sample: { auditedPages: number; failedPages: number };
    };
    expect(report.sample).toMatchObject({ auditedPages: 0, failedPages: 5 });
    // 0,25 $ par page, au moins 1 $.
    expect(report.ai).toMatchObject({ maxUsd: 1.25, spentUsd: 0 });
  });

  it('--ai-budget explicite : il l’emporte sur le plafond par défaut', async () => {
    const urls = [1, 2].map((n) => fixtureUrl(`sample/absente-${n}.html`));
    const { out, run } = harness(undefined, {
      env: {
        A11Y_LLM_PROVIDER: 'openai-compatible',
        A11Y_LLM_BASE_URL: 'http://127.0.0.1:9/v1',
        A11Y_LLM_MODEL: 'mini',
        A11Y_LLM_PRICE_INPUT: '0',
        A11Y_LLM_PRICE_OUTPUT: '0',
      },
      createLlmClient: () => createFakeLlmClient({ model: 'mini', responses: [] }),
    });
    await run(...urls, '--json', '--no-cache', '--ai-budget', '0.3');
    expect((JSON.parse(out.stdout) as { ai: { maxUsd: number } }).ai.maxUsd).toBe(0.3);
  });

  it.each<[string, unknown, RegExp]>([
    ['JSON illisible', '{ pages: ', /^Plan illisible : .*plan\.json : JSON invalide/],
    [
      'plan refusé par le schéma',
      { pages: [] },
      /^Plan d'audit invalide : pages : au moins une page/,
    ],
  ])('--plan, %s : code 2, aucun navigateur', async (_, content, message) => {
    const plan = await planFile(content);
    const { out, state, run } = harness();
    expect(await run('--plan', plan)).toBe(EXIT_CODE.usage);
    expect(out.stderr).toMatch(message);
    expect(out.stderr).toContain('--help');
    expect(state.opened).toBe(0);
  });

  it('--plan, fichier absent : code 2, aucun navigateur', async () => {
    const missing = join(await temporaryDir(), 'absent.json');
    const { out, state, run } = harness();
    expect(await run('--plan', missing)).toBe(EXIT_CODE.usage);
    expect(out.stderr).toContain(`Plan introuvable : ${missing}`);
    expect(state.opened).toBe(0);
  });

  it('deux fois la même adresse en arguments : code 2, aucun navigateur', async () => {
    const { out, state, run } = harness();
    const url = fixtureUrl('sample/next.html');
    expect(await run(url, url)).toBe(EXIT_CODE.usage);
    expect(out.stderr).toContain('adresse déjà présente (page-1)');
    expect(state.opened).toBe(0);
  });
});

describe('runCli : --data, enregistrement de l’audit (étape 4.3)', () => {
  const SAVED = /Audit enregistré : ([0-9a-f-]{36}) \((.+)\)\n/;

  /** Identifiant de l'audit cité sur la sortie d'erreur, après vérification du dossier. */
  function savedId(stderr: string, dir: string): string {
    const match = SAVED.exec(stderr);
    expect(match?.[2]).toBe(dir);
    return match?.[1] ?? '';
  }

  function openStored(dir: string) {
    const repository = openSqliteAuditRepository(join(dir, 'audits.db'));
    onTestFinished(() => repository.close());
    return repository;
  }

  async function isPng(path: string): Promise<boolean> {
    const png = await readFile(path);
    return [0x89, 0x50, 0x4e, 0x47].every((byte, index) => png[index] === byte);
  }

  it('échantillon : base et preuves dans le dossier (créé), nom, résumé inchangé ; code 0', async () => {
    const dir = join(await temporaryDir(), 'donnees');
    const { out, state, run } = harness();
    const code = await run(
      fixtureUrl('keyboard/trap.html'),
      fixtureUrl('sample/absente.html'),
      '--data',
      dir,
      '--name',
      'Essai',
    );
    expect(code).toBe(EXIT_CODE.ok);
    expect(out.stdout).toContain("d'un échantillon de 2 pages (1 auditée, 1 non auditable)");
    expect(out.stdout).not.toContain('Audit enregistré');
    const id = savedId(out.stderr, dir);
    const repository = openStored(dir);
    expect(repository.listAudits()).toEqual([
      expect.objectContaining({ id, name: 'Essai', pageCount: 2, auditedPages: 1, failedPages: 1 }),
    ]);
    const stored = repository.getAudit(id);
    expect(stored?.pages.map((page) => [page.id, page.audit.ok])).toEqual([
      ['page-1', true],
      ['page-2', false],
    ]);
    const files = join(dir, 'artifacts', id, 'page-1');
    expect(await isPng(join(files, 'keyboard', 'piege.png'))).toBe(true);
    expect(await isPng(join(files, 'snapshot', 'capture.png'))).toBe(true);
    expect(await readFile(join(files, 'snapshot', 'dom.html'), 'utf8')).toMatch(
      /^<!DOCTYPE html>/i,
    );
    expect(state).toEqual({ opened: 1, closed: 1 });
  });

  it('A11Y_DATA_DIR, une adresse seule : rapport de page affiché, enregistré comme un échantillon d’une page', async () => {
    const dir = await temporaryDir();
    const { out, run } = harness(undefined, { env: { A11Y_DATA_DIR: dir } });
    expect(await run(fixtureUrl('keyboard/trap.html'), '--json')).toBe(EXIT_CODE.ok);
    expect(JSON.parse(out.stdout)).toMatchObject({ format: 'a11y-auditor/page-audit' });
    const id = savedId(out.stderr, dir);
    const stored = openStored(dir).getAudit(id);
    expect(stored?.name).toBeNull();
    expect(stored?.plan).toEqual({ pages: [{ url: fixtureUrl('keyboard/trap.html') }] });
    expect(stored?.pages.map((page) => page.id)).toEqual(['page-1']);
    // Preuves rangées sous page-1, comme dans un échantillon.
    expect(await isPng(join(dir, 'artifacts', id, 'page-1', 'keyboard', 'piege.png'))).toBe(true);
    expect(await isPng(join(dir, 'artifacts', id, 'page-1', 'snapshot', 'capture.png'))).toBe(true);
  });

  it('--data l’emporte sur A11Y_DATA_DIR', async () => {
    const option = await temporaryDir();
    const variable = await temporaryDir();
    const { run } = harness(undefined, { env: { A11Y_DATA_DIR: variable } });
    expect(await run(fixtureUrl('axe/images.html'), '--data', option)).toBe(EXIT_CODE.ok);
    expect(existsSync(join(option, 'audits.db'))).toBe(true);
    expect(await readdir(variable)).toEqual([]);
  });

  it('page non auditable : enregistrée quand même, code 1', async () => {
    const dir = await temporaryDir();
    const { out, run } = harness();
    expect(await run(fixtureUrl('sample/absente.html'), '--data', dir)).toBe(
      EXIT_CODE.notAuditable,
    );
    const id = savedId(out.stderr, dir);
    expect(openStored(dir).getAudit(id)?.pages[0]?.audit.ok).toBe(false);
  });

  it.each([
    ['--data et --out', (dir: string) => ['--data', dir, '--out', join(dir, 'captures')], {}],
    ['A11Y_DATA_DIR et --out', (dir: string) => ['--out', join(dir, 'captures')], 'env'],
  ] as const)('%s : code 2, aucun navigateur, rien d’écrit', async (_, args, env) => {
    const dir = await temporaryDir();
    const { out, state, run } = harness(undefined, {
      env: env === 'env' ? { A11Y_DATA_DIR: dir } : {},
    });
    expect(await run(fixtureUrl('axe/images.html'), ...args(dir))).toBe(EXIT_CODE.usage);
    expect(out.stderr).toContain(
      '--out ne se combine pas avec le dossier de données (--data ou A11Y_DATA_DIR) : les preuves y sont rangées.',
    );
    expect(state.opened).toBe(0);
    expect(await readdir(dir)).toEqual([]);
  });

  it('base d’une version plus récente : code 2 avant d’ouvrir le navigateur', async () => {
    const dir = await temporaryDir();
    const db = new DatabaseSync(join(dir, 'audits.db'));
    db.exec('PRAGMA user_version = 99');
    db.close();
    const { out, state, run } = harness();
    expect(await run(fixtureUrl('axe/images.html'), '--data', dir)).toBe(EXIT_CODE.usage);
    expect(out.stderr).toContain('version 99');
    expect(out.stderr).toContain('Aide : a11y-audit --help');
    expect(state.opened).toBe(0);
  });

  it('base illisible : code 2 avant d’ouvrir le navigateur', async () => {
    const dir = await temporaryDir();
    await writeFile(join(dir, 'audits.db'), 'pas une base, juste un texte assez long pour SQLite');
    const { out, state, run } = harness();
    expect(await run(fixtureUrl('axe/images.html'), '--data', dir)).toBe(EXIT_CODE.usage);
    expect(out.stderr).toContain(`Base d'audits illisible : ${join(dir, 'audits.db')}`);
    expect(state.opened).toBe(0);
  });

  it('échec de l’enregistrement après l’audit : rapport affiché quand même, message, code 3 ; base fermée', async () => {
    const dir = await temporaryDir();
    let closed = 0;
    const { out, run } = harness(undefined, {
      openRepository: (file) => {
        const real = openSqliteAuditRepository(file);
        return {
          ...real,
          saveAudit: () => Promise.reject(new Error('disque plein')),
          close: () => {
            closed++;
            real.close();
          },
        };
      },
    });
    expect(await run(fixtureUrl('axe/images.html'), '--json', '--data', dir)).toBe(
      EXIT_CODE.unexpected,
    );
    expect(JSON.parse(out.stdout)).toMatchObject({ format: 'a11y-auditor/page-audit' });
    expect(out.stderr).toContain('Enregistrement de l’audit impossible : disque plein');
    expect(out.stderr).not.toMatch(SAVED);
    expect(closed).toBe(1);
  });

  it('échec de l’enregistrement d’un échantillon : code 3 (et non le code de l’audit)', async () => {
    const dir = await temporaryDir();
    const { out, run } = harness(undefined, {
      openRepository: (file) => ({
        ...openSqliteAuditRepository(file),
        saveAudit: () => Promise.reject(new Error('disque plein')),
      }),
    });
    const code = await run(
      fixtureUrl('sample/absente-1.html'),
      fixtureUrl('sample/absente-2.html'),
      '--data',
      dir,
    );
    expect(code).toBe(EXIT_CODE.unexpected);
    expect(out.stderr).toContain('Enregistrement de l’audit impossible : disque plein');
  });

  it('sans --data ni A11Y_DATA_DIR : aucune base ouverte', async () => {
    let opened = 0;
    const { out, run } = harness(undefined, {
      openRepository: (file) => {
        opened++;
        return openSqliteAuditRepository(file);
      },
    });
    expect(await run(fixtureUrl('axe/images.html'))).toBe(EXIT_CODE.ok);
    expect(opened).toBe(0);
    expect(out.stderr).not.toMatch(SAVED);
  });
});
