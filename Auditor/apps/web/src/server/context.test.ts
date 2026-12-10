import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openSqliteAuditRepository } from '@a11y-auditor/core/store';
import { describe, expect, it, onTestFinished } from 'vitest';
import { resolveDataState, type DataState } from './context.ts';

async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'a11y-web-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** Ferme la base ouverte par un état `ready`. */
function closeWhenDone(state: DataState): DataState {
  if (state.kind === 'ready') onTestFinished(() => state.context.repository.close());
  return state;
}

describe('resolveDataState (spec 5.1, §5)', () => {
  it('A11Y_DATA_DIR absente ou vide : non configuré', () => {
    expect(resolveDataState({})).toEqual({ kind: 'not-configured' });
    expect(resolveDataState({ A11Y_DATA_DIR: '' })).toEqual({ kind: 'not-configured' });
    expect(resolveDataState({ A11Y_DATA_DIR: '   ' })).toEqual({ kind: 'not-configured' });
  });

  it('base absente : « aucune base », dossier cité, base jamais créée', async () => {
    const dir = await temporaryDir();
    expect(resolveDataState({ A11Y_DATA_DIR: dir })).toEqual({ kind: 'no-database', dataDir: dir });
    expect(existsSync(join(dir, 'audits.db'))).toBe(false);
  });

  it('dossier inexistant : « aucune base », rien n’est créé', async () => {
    const dir = join(await temporaryDir(), 'absent');
    expect(resolveDataState({ A11Y_DATA_DIR: dir })).toEqual({ kind: 'no-database', dataDir: dir });
    expect(existsSync(dir)).toBe(false);
  });

  it('base d’une version future : erreur qui cite le message du cœur', async () => {
    const dir = await temporaryDir();
    const db = new DatabaseSync(join(dir, 'audits.db'));
    db.exec('PRAGMA user_version = 99');
    db.close();
    const state = resolveDataState({ A11Y_DATA_DIR: dir });
    expect(state.kind).toBe('error');
    expect(state.kind === 'error' && state.message).toMatch(/^Base d'audits de version 99/);
  });

  it('fichier qui n’est pas une base : erreur', async () => {
    const dir = await temporaryDir();
    await writeFile(join(dir, 'audits.db'), 'ceci n’est pas une base SQLite, vraiment pas du tout');
    const state = resolveDataState({ A11Y_DATA_DIR: dir });
    expect(state.kind === 'error' && state.message).toMatch(/^Base d'audits illisible/);
  });

  it('base valide : dépôt ouvert, référentiel 4.1.2, fuseau donné', async () => {
    const dir = await temporaryDir();
    openSqliteAuditRepository(join(dir, 'audits.db')).close();
    // Fuseau différent de celui de la machine de développement, pour distinguer l'option du défaut.
    const state = closeWhenDone(
      resolveDataState({ A11Y_DATA_DIR: dir }, { timeZone: 'Pacific/Auckland' }),
    );
    if (state.kind !== 'ready') throw new Error(`état inattendu : ${state.kind}`);
    expect(state.context.repository.listAudits()).toEqual([]);
    expect(state.context.referential.version).toBe('4.1.2');
    expect(state.context.timeZone).toBe('Pacific/Auckland');
  });

  it('fuseau par défaut : celui du système', async () => {
    const dir = await temporaryDir();
    openSqliteAuditRepository(join(dir, 'audits.db')).close();
    const state = closeWhenDone(resolveDataState({ A11Y_DATA_DIR: dir }));
    expect(state.kind === 'ready' && state.context.timeZone).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
  });

  it('création demandée (spec 5.2, §6.1) : dossier et base créés, état prêt', async () => {
    const dir = join(await temporaryDir(), 'neuf', 'donnees');
    const state = closeWhenDone(resolveDataState({ A11Y_DATA_DIR: dir }, { create: true }));
    expect(state.kind).toBe('ready');
    expect(existsSync(join(dir, 'audits.db'))).toBe(true);
  });

  it('IA disponible si un fournisseur est configuré (variables vides ignorées)', async () => {
    const dir = await temporaryDir();
    openSqliteAuditRepository(join(dir, 'audits.db')).close();
    const aiOf = (env: Record<string, string>) => {
      const state = closeWhenDone(resolveDataState({ A11Y_DATA_DIR: dir, ...env }));
      return state.kind === 'ready' && state.context.aiAvailable;
    };
    expect(aiOf({})).toBe(false);
    expect(aiOf({ ANTHROPIC_API_KEY: '' })).toBe(false);
    expect(aiOf({ ANTHROPIC_API_KEY: 'sk-test' })).toBe(true);
    expect(aiOf({ A11Y_LLM_PROVIDER: 'openai-compatible' })).toBe(true);
  });

  it('moteur de l’application ; identifiants UUID neufs', async () => {
    const dir = await temporaryDir();
    openSqliteAuditRepository(join(dir, 'audits.db')).close();
    const state = closeWhenDone(resolveDataState({ A11Y_DATA_DIR: dir }));
    if (state.kind !== 'ready') throw new Error(`état inattendu : ${state.kind}`);
    expect(state.context.engine.name).toBe('@a11y-auditor/core');
    expect(state.context.engine.version).toMatch(/^\d+\.\d+\.\d+/);
    const [a, b] = [state.context.newId(), state.context.newId()];
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(b);
  });

  it('ouverture déléguée (option open) : chemin de la base', async () => {
    const dir = await temporaryDir();
    await writeFile(join(dir, 'audits.db'), '');
    const opened: string[] = [];
    closeWhenDone(
      resolveDataState(
        { A11Y_DATA_DIR: dir },
        {
          open: (file) => {
            opened.push(file);
            return openSqliteAuditRepository(':memory:');
          },
        },
      ),
    );
    expect(opened).toEqual([join(dir, 'audits.db')]);
  });
});
