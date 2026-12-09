import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createFileLlmCache,
  createMemoryLlmCache,
  InvalidLlmCacheKeyError,
  type LlmCache,
  type LlmCacheEntry,
} from './cache.ts';

const KEY = 'ab' + '0'.repeat(62);
const OTHER_KEY = 'cd' + '1'.repeat(62);
const CREATED = '2026-12-09T10:00:00.000Z';
const ENTRY: LlmCacheEntry = {
  value: { items: [{ id: 'img-1', verdict: 'pertinent' }] },
  model: 'claude-opus-5-5',
  createdAt: CREATED,
};

const dirs: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'a11y-llm-cache-'));
  dirs.push(dir);
  return dir;
}
afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

type Factory = (options?: { maxAgeMs?: number; now?: () => number }) => Promise<LlmCache>;

const FACTORIES: [string, Factory][] = [
  ['mémoire', (options) => Promise.resolve(createMemoryLlmCache(options))],
  ['fichier', async (options) => createFileLlmCache(await tempDir(), options)],
];

describe.each(FACTORIES)('cache %s : contrat commun', (_name, create) => {
  it('absence : undefined', async () => {
    const cache = await create();
    expect(await cache.get(KEY)).toBeUndefined();
  });

  it('écriture puis lecture', async () => {
    const cache = await create();
    await cache.set(KEY, ENTRY);
    expect(await cache.get(KEY)).toEqual(ENTRY);
    expect(await cache.get(OTHER_KEY)).toBeUndefined();
  });

  it('remplacement d’une entrée', async () => {
    const cache = await create();
    await cache.set(KEY, ENTRY);
    await cache.set(KEY, { ...ENTRY, value: 'nouveau' });
    expect((await cache.get(KEY))?.value).toBe('nouveau');
  });

  it('valeur rendue copiée : la modifier n’altère pas le cache', async () => {
    const cache = await create();
    const entry = structuredClone(ENTRY);
    await cache.set(KEY, entry);
    (entry.value as { items: unknown[] }).items.push('après écriture');
    const read = await cache.get(KEY);
    (read?.value as { items: unknown[] }).items.push('après lecture');
    expect(await cache.get(KEY)).toEqual(ENTRY);
  });

  it('maxAgeMs : entrée gardée jusqu’à la limite, ignorée au-delà', async () => {
    let now = Date.parse(CREATED);
    const cache = await create({ maxAgeMs: 1000, now: () => now });
    await cache.set(KEY, ENTRY);
    now += 1000;
    expect(await cache.get(KEY)).toEqual(ENTRY);
    now += 1;
    expect(await cache.get(KEY)).toBeUndefined();
  });

  it('sans maxAgeMs : aucune limite', async () => {
    const cache = await create({ now: () => Date.parse('2099-01-01T00:00:00.000Z') });
    await cache.set(KEY, ENTRY);
    expect(await cache.get(KEY)).toEqual(ENTRY);
  });
});

describe('createFileLlmCache', () => {
  it('persistance : une autre instance sur le même dossier relit l’entrée', async () => {
    const dir = await tempDir();
    await createFileLlmCache(dir).set(KEY, ENTRY);
    expect(await createFileLlmCache(dir).get(KEY)).toEqual(ENTRY);
  });

  it('chemin <2 caractères>/<clé>.json ; contenu = l’entrée seule ; aucun fichier temporaire', async () => {
    const dir = await tempDir();
    await createFileLlmCache(dir).set(KEY, ENTRY);
    expect(await readdir(dir)).toEqual(['ab']);
    expect(await readdir(join(dir, 'ab'))).toEqual([`${KEY}.json`]);
    const stored: unknown = JSON.parse(await readFile(join(dir, 'ab', `${KEY}.json`), 'utf8'));
    expect(stored).toEqual(ENTRY);
  });

  it.each([
    ['JSON illisible', '{"value": '],
    ['forme inattendue', '{"value":1}'],
    ['valeur absente', JSON.stringify({ model: 'm', createdAt: CREATED })],
    ['date invalide', JSON.stringify({ value: 1, model: 'm', createdAt: 'hier' })],
    ['date absente', JSON.stringify({ value: 1, model: 'm' })],
    ['modèle absent', JSON.stringify({ value: 1, createdAt: CREATED })],
  ])('fichier %s : undefined, puis réécrit', async (_case, content) => {
    const dir = await tempDir();
    await mkdir(join(dir, 'ab'));
    await writeFile(join(dir, 'ab', `${KEY}.json`), content);
    const cache = createFileLlmCache(dir);
    expect(await cache.get(KEY)).toBeUndefined();
    await cache.set(KEY, ENTRY);
    expect(await cache.get(KEY)).toEqual(ENTRY);
  });

  it.each(['../' + '0'.repeat(61), 'AB' + '0'.repeat(62), 'ab', '0'.repeat(65), ''])(
    'clé invalide « %s » : InvalidLlmCacheKeyError, rien d’écrit',
    async (key) => {
      const dir = await tempDir();
      const cache = createFileLlmCache(dir);
      await expect(cache.get(key)).rejects.toBeInstanceOf(InvalidLlmCacheKeyError);
      await expect(cache.set(key, ENTRY)).rejects.toBeInstanceOf(InvalidLlmCacheKeyError);
      expect(await readdir(dir)).toEqual([]);
    },
  );

  it('lecture impossible pour une autre raison (chemin occupé par un dossier) : promesse rejetée', async () => {
    const dir = await tempDir();
    await mkdir(join(dir, 'ab', `${KEY}.json`), { recursive: true });
    await expect(createFileLlmCache(dir).get(KEY)).rejects.toMatchObject({ code: 'EISDIR' });
  });

  it('dossier absent : créé à la première écriture', async () => {
    const dir = join(await tempDir(), 'cache', 'llm');
    const cache = createFileLlmCache(dir);
    expect(await cache.get(KEY)).toBeUndefined();
    await cache.set(KEY, ENTRY);
    expect(await cache.get(KEY)).toEqual(ENTRY);
  });
});
