import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

/**
 * Entrepôt des fichiers de preuve (captures…) : dossier local aujourd'hui, stockage objet en mode serveur
 * (architecture, §8). Une clé ne s'écrit qu'une fois.
 */
export interface ArtifactStore {
  /** Enregistre un fichier ; renvoie sa référence (à citer en preuve). Clé déjà prise : `ArtifactExistsError`. */
  put(key: string, data: Uint8Array): Promise<string>;
  /** Contenu d'un fichier enregistré. Référence inconnue : `UnknownArtifactError`. */
  get(ref: string): Promise<Uint8Array>;
}

/** Clé hors du format : segments `[a-z0-9._-]+` séparés par `/`, ni `.` ni `..`. */
export class InvalidArtifactKeyError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(`Clé de fichier refusée : « ${key} ».`);
    this.name = 'InvalidArtifactKeyError';
    this.key = key;
  }
}

/** Clé déjà écrite : une preuve ne change pas après coup. */
export class ArtifactExistsError extends Error {
  readonly key: string;

  constructor(key: string) {
    super(`Fichier déjà enregistré : « ${key} ».`);
    this.name = 'ArtifactExistsError';
    this.key = key;
  }
}

/** Référence qui ne désigne aucun fichier enregistré. */
export class UnknownArtifactError extends Error {
  readonly ref: string;

  constructor(ref: string) {
    super(`Fichier inconnu : « ${ref} ».`);
    this.name = 'UnknownArtifactError';
    this.ref = ref;
  }
}

const SEGMENT = /^[a-z0-9._-]+$/;

/**
 * Dossier réservé d'une page dans l'entrepôt d'un audit : DOM rendu et capture pleine page
 * (`page-1/snapshot/…`, spec 4.3). Aucun détecteur ne peut porter cet identifiant.
 */
export const SNAPSHOT_ARTIFACT_DIR = 'snapshot';

/** Segment de clé valide : `[a-z0-9._-]+`, ni `.` ni `..`. */
export function isArtifactKeySegment(segment: string): boolean {
  return SEGMENT.test(segment) && segment !== '.' && segment !== '..';
}

/** Vérifie une clé (ou une référence) et la renvoie ; `InvalidArtifactKeyError` sinon. */
function checkKey(key: string): string {
  if (!key.split('/').every(isArtifactKeySegment)) throw new InvalidArtifactKeyError(key);
  return key;
}

/** Code d'une erreur système Node (`ENOENT`…), s'il y en a un. */
function errorCode(error: unknown): unknown {
  return error instanceof Error && 'code' in error ? error.code : undefined;
}

/** Entrepôt en mémoire (tests ; défaut de l'orchestrateur). */
export function createMemoryArtifactStore(): ArtifactStore {
  const files = new Map<string, Uint8Array>();
  // `Promise.resolve().then` : toute erreur devient une promesse rejetée, comme pour l'entrepôt sur dossier.
  return {
    put: (key, data) =>
      Promise.resolve().then(() => {
        if (files.has(checkKey(key))) throw new ArtifactExistsError(key);
        files.set(key, data.slice());
        return key;
      }),
    get: (ref) =>
      Promise.resolve().then(() => {
        const data = files.get(checkKey(ref));
        if (data === undefined) throw new UnknownArtifactError(ref);
        return data.slice();
      }),
  };
}

/** Entrepôt dans un dossier local : `dir/<clé>`. Rien n'est écrit hors de `dir`. */
export function createDirectoryArtifactStore(dir: string): ArtifactStore {
  return {
    async put(key, data) {
      const path = join(dir, ...checkKey(key).split('/'));
      await mkdir(dirname(path), { recursive: true });
      try {
        // `wx` : échoue si le fichier existe, même écrit par un autre processus.
        await writeFile(path, data, { flag: 'wx' });
      } catch (error) {
        if (errorCode(error) === 'EEXIST') throw new ArtifactExistsError(key);
        throw error;
      }
      return key;
    },
    async get(ref) {
      const path = join(dir, ...checkKey(ref).split('/'));
      try {
        return new Uint8Array(await readFile(path));
      } catch (error) {
        const code = errorCode(error);
        if (code === 'ENOENT' || code === 'EISDIR' || code === 'ENOTDIR') {
          throw new UnknownArtifactError(ref);
        }
        throw error;
      }
    },
  };
}

/** Vue d'un entrepôt dont les clés sont préfixées par `prefix/` (un détecteur ne voit que ses fichiers). */
export function scopeArtifactStore(store: ArtifactStore, prefix: string): ArtifactStore {
  if (!isArtifactKeySegment(prefix)) throw new InvalidArtifactKeyError(prefix);
  return {
    // L'entrepôt vérifie la clé complète : « ../b/x.png » donne « a/../b/x.png », refusée.
    put: (key, data) => store.put(`${prefix}/${key}`, data),
    get: (ref) => store.get(ref),
  };
}
