import { existsSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it, onTestFinished } from 'vitest';
import {
  ArtifactExistsError,
  createDirectoryArtifactStore,
  createMemoryArtifactStore,
  InvalidArtifactKeyError,
  scopeArtifactStore,
  UnknownArtifactError,
  type ArtifactStore,
} from './artifact-store.ts';

const bytes = (...values: number[]) => new Uint8Array(values);

/** Clés refusées : vide, segment vide, `.`/`..`, absolue, majuscules, espace, antislash, fin en `/`. */
const INVALID_KEYS = [
  '',
  '/a.png',
  'a//b.png',
  '../a.png',
  'a/../b.png',
  './a.png',
  'A.png',
  'a b.png',
  'a\\b.png',
  'a/',
];

async function temporaryDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'a11y-artifacts-'));
  onTestFinished(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

/** Comportement commun aux deux implémentations. */
function behavesLikeAnArtifactStore(name: string, create: () => Promise<ArtifactStore>) {
  describe(`${name} : contrat d'ArtifactStore`, () => {
    it('put puis get rendent les mêmes octets ; la référence est la clé', async () => {
      const store = await create();
      const ref = await store.put('keyboard/piege-1.png', bytes(1, 2, 3));
      expect(ref).toBe('keyboard/piege-1.png');
      expect(await store.get(ref)).toEqual(bytes(1, 2, 3));
    });

    it('clé déjà prise : ArtifactExistsError, contenu d’origine conservé', async () => {
      const store = await create();
      await store.put('a.png', bytes(1));
      await expect(store.put('a.png', bytes(2))).rejects.toBeInstanceOf(ArtifactExistsError);
      expect(await store.get('a.png')).toEqual(bytes(1));
    });

    it('référence inconnue : UnknownArtifactError', async () => {
      const store = await create();
      await expect(store.get('absent.png')).rejects.toBeInstanceOf(UnknownArtifactError);
    });

    it.each(INVALID_KEYS)('clé « %s » : InvalidArtifactKeyError', async (key) => {
      const store = await create();
      await expect(store.put(key, bytes(1))).rejects.toBeInstanceOf(InvalidArtifactKeyError);
    });

    it.each(INVALID_KEYS)('référence « %s » en lecture : InvalidArtifactKeyError', async (ref) => {
      const store = await create();
      await expect(store.get(ref)).rejects.toBeInstanceOf(InvalidArtifactKeyError);
    });

    it('clés acceptées : chiffres, points, tirets, soulignés, sous-dossiers', async () => {
      const store = await create();
      for (const key of ['a.png', 'x/y/z_1-2.v3.png', '0/1']) {
        expect(await store.put(key, bytes(0))).toBe(key);
      }
    });

    it('les octets enregistrés sont une copie : modifier l’original ne change rien', async () => {
      const store = await create();
      const data = bytes(1, 2, 3);
      await store.put('copie.png', data);
      data[0] = 9;
      expect(await store.get('copie.png')).toEqual(bytes(1, 2, 3));
      const read = await store.get('copie.png');
      read[1] = 9;
      expect(await store.get('copie.png')).toEqual(bytes(1, 2, 3));
    });
  });
}

behavesLikeAnArtifactStore('createMemoryArtifactStore', () =>
  Promise.resolve(createMemoryArtifactStore()),
);
behavesLikeAnArtifactStore('createDirectoryArtifactStore', async () =>
  createDirectoryArtifactStore(await temporaryDir()),
);

describe('createMemoryArtifactStore', () => {
  it('deux entrepôts sont indépendants', async () => {
    const first = createMemoryArtifactStore();
    await first.put('a.png', bytes(1));
    await expect(createMemoryArtifactStore().get('a.png')).rejects.toBeInstanceOf(
      UnknownArtifactError,
    );
  });
});

describe('createDirectoryArtifactStore', () => {
  it('écrit le fichier à dir/<clé>, sous-dossiers créés', async () => {
    const dir = await temporaryDir();
    await createDirectoryArtifactStore(dir).put('keyboard/etapes/piege.png', bytes(7, 8));
    expect(await readFile(join(dir, 'keyboard', 'etapes', 'piege.png'))).toEqual(
      Buffer.from([7, 8]),
    );
  });

  it('fichier déjà présent sur le disque (écrit par un autre) : ArtifactExistsError', async () => {
    const dir = await temporaryDir();
    await writeFile(join(dir, 'deja.png'), Buffer.from([1]));
    await expect(
      createDirectoryArtifactStore(dir).put('deja.png', bytes(2)),
    ).rejects.toBeInstanceOf(ArtifactExistsError);
    expect(await readFile(join(dir, 'deja.png'))).toEqual(Buffer.from([1]));
  });

  it('lit un fichier écrit par une autre instance sur le même dossier', async () => {
    const dir = await temporaryDir();
    await createDirectoryArtifactStore(dir).put('a.png', bytes(5));
    expect(await createDirectoryArtifactStore(dir).get('a.png')).toEqual(bytes(5));
  });

  it('référence qui désigne un dossier, ou passe par un fichier : UnknownArtifactError', async () => {
    const store = createDirectoryArtifactStore(await temporaryDir());
    await store.put('dossier/a.png', bytes(1));
    await expect(store.get('dossier')).rejects.toBeInstanceOf(UnknownArtifactError);
    await expect(store.get('dossier/a.png/b.png')).rejects.toBeInstanceOf(UnknownArtifactError);
  });

  it('aucune écriture hors du dossier, même avec une clé refusée', async () => {
    const parent = await temporaryDir();
    const dir = join(parent, 'entrepot');
    const store = createDirectoryArtifactStore(dir);
    await expect(store.put('../dehors.png', bytes(1))).rejects.toBeInstanceOf(
      InvalidArtifactKeyError,
    );
    expect(await readdir(parent)).not.toContain('dehors.png');
    expect(existsSync(join(dirname(dir), 'dehors.png'))).toBe(false);
  });
});

describe('scopeArtifactStore', () => {
  it('préfixe les clés : référence « <préfixe>/<clé> », lisible dans l’entrepôt et dans la vue', async () => {
    const store = createMemoryArtifactStore();
    const view = scopeArtifactStore(store, 'keyboard');
    const ref = await view.put('piege.png', bytes(4));
    expect(ref).toBe('keyboard/piege.png');
    expect(await store.get('keyboard/piege.png')).toEqual(bytes(4));
    expect(await view.get('keyboard/piege.png')).toEqual(bytes(4));
  });

  it('deux vues ne se gênent pas sur une même clé', async () => {
    const store = createMemoryArtifactStore();
    await scopeArtifactStore(store, 'a').put('x.png', bytes(1));
    await scopeArtifactStore(store, 'b').put('x.png', bytes(2));
    expect(await store.get('a/x.png')).toEqual(bytes(1));
    expect(await store.get('b/x.png')).toEqual(bytes(2));
  });

  it('une clé refusée dans la vue reste refusée (pas de sortie du préfixe par « .. »)', async () => {
    const view = scopeArtifactStore(createMemoryArtifactStore(), 'a');
    await expect(view.put('../b/x.png', bytes(1))).rejects.toBeInstanceOf(InvalidArtifactKeyError);
  });

  it('préfixe refusé (format de clé) : InvalidArtifactKeyError dès la création', () => {
    expect(() => scopeArtifactStore(createMemoryArtifactStore(), 'Axe Core')).toThrow(
      InvalidArtifactKeyError,
    );
  });
});
