import { z } from 'zod';
import type { CriterionId, TestId } from '../model/index.ts';
import official412 from './data/rgaa-4.1.2/criteres.json' with { type: 'json' };
import { RgaaFormatError, UnknownCriterionError } from './errors.ts';
import { officialFileSchema, type OfficialFile } from './official-format.ts';

export type RgaaVersion = '4.1.2';

export interface RgaaTheme {
  readonly number: number;
  readonly title: string;
}

export interface RgaaTest {
  readonly id: TestId;
  /** Lignes officielles, en Markdown : une question, éventuellement suivie de conditions. */
  readonly text: readonly string[];
}

export interface RgaaCriterion {
  readonly id: CriterionId;
  readonly theme: number;
  readonly number: number;
  /** Intitulé officiel, en Markdown (liens vers le glossaire conservés). */
  readonly title: string;
  readonly tests: readonly RgaaTest[];
  readonly wcag: readonly string[];
  readonly techniques: readonly string[];
  readonly technicalNotes: readonly string[];
  readonly particularCases: readonly string[];
}

export interface RgaaReferential {
  readonly version: RgaaVersion;
  readonly themes: readonly RgaaTheme[];
  /** Dans l'ordre du référentiel. */
  readonly criteria: readonly RgaaCriterion[];
  /** `false` pour `?` et tout identifiant hors référentiel. */
  has(id: string): boolean;
  /** Lève `UnknownCriterionError` si le critère n'existe pas dans cette version. */
  get(id: string): RgaaCriterion;
}

const OFFICIAL_FILES: Record<RgaaVersion, unknown> = {
  '4.1.2': official412,
};

type OfficialCriterium = OfficialFile['topics'][number]['criteria'][number]['criterium'];

function toTests(
  version: RgaaVersion,
  criterionId: string,
  tests: OfficialCriterium['tests'],
): RgaaTest[] {
  const numbers = Object.keys(tests)
    .map(Number)
    .sort((a, b) => a - b);
  if (numbers.length === 0) {
    throw new RgaaFormatError(`RGAA ${version} : critère ${criterionId} sans test.`);
  }
  return numbers.map((testNumber, index) => {
    const id = `${criterionId}.${index + 1}`;
    if (testNumber !== index + 1) {
      throw new RgaaFormatError(
        `RGAA ${version} : test ${id} manquant ou mal numéroté (trouvé ${testNumber}).`,
      );
    }
    const text = tests[String(testNumber)] ?? [];
    if (text.length === 0 || text.some((line) => line.trim() === '')) {
      throw new RgaaFormatError(`RGAA ${version} : test ${id} vide.`);
    }
    return { id, text };
  });
}

/** Met à plat les listes à puces : chaque élément garde son texte officiel (et son `- ` initial). */
function flattenBlocks(blocks: OfficialCriterium['technicalNote']): string[] {
  return (blocks ?? []).flatMap((block) => (typeof block === 'string' ? [block] : block.ul));
}

function toCriterion(
  version: RgaaVersion,
  theme: number,
  criterium: OfficialCriterium,
): RgaaCriterion {
  const id = `${theme}.${criterium.number}`;
  const references = criterium.references ?? [];
  return {
    id,
    theme,
    number: criterium.number,
    title: criterium.title,
    tests: toTests(version, id, criterium.tests),
    wcag: references.flatMap((reference) => reference.wcag ?? []),
    techniques: references.flatMap((reference) => reference.techniques ?? []),
    technicalNotes: flattenBlocks(criterium.technicalNote),
    particularCases: flattenBlocks(criterium.particularCases),
  };
}

/**
 * Construit le référentiel à partir du contenu d'un fichier au format officiel.
 * Lève `RgaaFormatError` si la structure ou la numérotation est incohérente.
 */
export function buildReferential(raw: unknown, version: RgaaVersion): RgaaReferential {
  const parsed = officialFileSchema.safeParse(raw);
  if (!parsed.success) {
    throw new RgaaFormatError(
      `Fichier du RGAA ${version} mal formé :\n${z.prettifyError(parsed.error)}`,
    );
  }

  const themes: RgaaTheme[] = [];
  const criteria: RgaaCriterion[] = [];
  parsed.data.topics.forEach((topic, topicIndex) => {
    const theme = topicIndex + 1;
    if (topic.number !== theme) {
      throw new RgaaFormatError(
        `RGAA ${version} : thématique ${theme} manquante ou mal numérotée (trouvé ${topic.number}).`,
      );
    }
    if (topic.criteria.length === 0) {
      throw new RgaaFormatError(`RGAA ${version} : thématique ${theme} sans critère.`);
    }
    themes.push({ number: theme, title: topic.topic });
    topic.criteria.forEach(({ criterium }, criterionIndex) => {
      const expected = criterionIndex + 1;
      if (criterium.number !== expected) {
        throw new RgaaFormatError(
          `RGAA ${version} : critère ${theme}.${expected} manquant ou mal numéroté (trouvé ${theme}.${criterium.number}).`,
        );
      }
      criteria.push(toCriterion(version, theme, criterium));
    });
  });

  const byId = new Map(criteria.map((criterion) => [criterion.id, criterion]));
  return {
    version,
    themes,
    criteria,
    has: (id) => byId.has(id),
    get(id) {
      const criterion = byId.get(id);
      if (criterion === undefined) {
        throw new UnknownCriterionError(`Critère « ${id} » inconnu dans le RGAA ${version}.`);
      }
      return criterion;
    },
  };
}

const loaded = new Map<RgaaVersion, RgaaReferential>();

/** Référentiel officiel embarqué pour cette version ; chargé et vérifié une seule fois. */
export function loadRgaaReferential(version: RgaaVersion): RgaaReferential {
  let referential = loaded.get(version);
  if (referential === undefined) {
    referential = buildReferential(OFFICIAL_FILES[version], version);
    loaded.set(version, referential);
  }
  return referential;
}
