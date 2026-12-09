import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixtureUrl, newGuardedContext } from '@a11y-auditor/core/testing';
import { describe, expect, it, onTestFinished } from 'vitest';
import { EXIT_CODE, runCli, type CliDeps } from './cli.ts';

/** Sorties capturées et contexte de test (garde-fou réseau du harnais), dont on compte les fermetures. */
function harness(openContext?: CliDeps['openContext']) {
  const out = { stdout: '', stderr: '' };
  const state = { opened: 0, closed: 0 };
  const deps: CliDeps = {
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
      /Détecteurs : axe 4\.14\.1, réussi \(\d+ ms\) ; html-checks 1\.0\.0, réussi \(\d+ ms\) ; nu-html 26\.11\.28, réussi \(\d+ ms\) ; dom-inventory 1\.0\.0, réussi \(\d+ ms\) ; keyboard 1\.0\.0, réussi \(\d+ ms\) ; skip-link 1\.0\.0, réussi \(\d+ ms\) ; reflow 1\.0\.0, réussi \(\d+ ms\) ; focus-visible 1\.0\.0, réussi \(\d+ ms\) ; text-zoom 1\.0\.0, réussi \(\d+ ms\) ; text-spacing 1\.0\.0, réussi \(\d+ ms\) ; new-window 1\.0\.0, réussi \(\d+ ms\) ; orientation 1\.0\.0, réussi \(\d+ ms\) ; autoplay 1\.0\.0, réussi \(\d+ ms\)/,
    );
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
