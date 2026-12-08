import { fixtureUrl, newGuardedContext } from '@a11y-auditor/core/testing';
import { describe, expect, it } from 'vitest';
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
    expect(out.stdout).toContain(
      'Non conformes : 2   À vérifier : 0   Aucun problème détecté : 25   Non applicables : 10   Non évalués : 69',
    );
    expect(out.stdout).toContain('Non conformes : 1.1 (6 constats), 8.2 (3 constats)');
    expect(out.stdout).toContain('À vérifier : aucun');
    expect(out.stdout).toContain('Constats non rattachés : 0');
    expect(out.stdout).toMatch(
      /Détecteurs : axe 4\.14\.1, réussi \(\d+ ms\) ; html-checks 1\.0\.0, réussi \(\d+ ms\) ; nu-html 26\.11\.28, réussi \(\d+ ms\) ; dom-inventory 1\.0\.0, réussi \(\d+ ms\)/,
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
