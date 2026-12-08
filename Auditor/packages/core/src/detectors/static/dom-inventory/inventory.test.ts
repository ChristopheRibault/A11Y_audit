import { describe, expect, it } from 'vitest';
import type { CriterionId } from '../../../model/index.ts';
import { compareCriterionIds, loadRgaaReferential } from '../../../referential/index.ts';
import { INVENTORY_FAMILIES, inventoryToDetectorResult, type FrameInventory } from './inventory.ts';

const referential = loadRgaaReferential('4.1.2');

const range = (theme: number, from: number, to: number): CriterionId[] =>
  Array.from({ length: to - from + 1 }, (_, i) => `${theme}.${from + i}`);

/** Critères rendus applicables par chaque famille (spec 1.7, §4.2). */
const FAMILY_CRITERIA: Record<string, CriterionId[]> = {
  images: range(1, 1, 9),
  frames: ['2.1', '2.2'],
  media: [...range(4, 1, 7), '4.10', '4.11'],
  tables: range(5, 1, 8),
  links: ['6.1', '6.2'],
  forms: range(11, 1, 13),
};
const FAMILY_IDS = Object.keys(FAMILY_CRITERIA);
const ALL = Object.values(FAMILY_CRITERIA).flat().sort(compareCriterionIds);

function counts(present: Record<string, number> = {}): Record<string, number> {
  return Object.fromEntries(FAMILY_IDS.map((id) => [id, present[id] ?? 0]));
}

function frame(
  present: Record<string, number> = {},
  url = 'http://127.0.0.1/page.html',
): FrameInventory {
  return { ok: true, url, counts: counts(present) };
}

function without(...families: string[]): CriterionId[] {
  const blocked = new Set(families.flatMap((family) => FAMILY_CRITERIA[family] ?? []));
  return ALL.filter((criterion) => !blocked.has(criterion));
}

describe('INVENTORY_FAMILIES', () => {
  it('six familles, avec les critères de la spec', () => {
    expect(
      Object.fromEntries(INVENTORY_FAMILIES.map((family) => [family.id, [...family.criteria]])),
    ).toEqual(FAMILY_CRITERIA);
  });

  it('43 critères en tout, tous dans le référentiel, sans doublon', () => {
    const all = INVENTORY_FAMILIES.flatMap((family) => family.criteria);
    expect(all).toHaveLength(43);
    expect(new Set(all).size).toBe(43);
    for (const criterion of all) expect(referential.has(criterion), criterion).toBe(true);
  });

  it('les médias non temporels (4.8, 4.9, 4.12, 4.13) ne sont jamais proposés', () => {
    const all = INVENTORY_FAMILIES.flatMap((family) => family.criteria);
    for (const criterion of ['4.8', '4.9', '4.12', '4.13']) expect(all).not.toContain(criterion);
  });

  it('chaque famille a un sélecteur', () => {
    for (const family of INVENTORY_FAMILIES) expect(family.selector.trim(), family.id).not.toBe('');
  });
});

describe('inventoryToDetectorResult', () => {
  it('aucun élément : les 43 critères, dans l’ordre du référentiel ; ni constat ni avertissement', () => {
    expect(inventoryToDetectorResult([frame()])).toEqual({
      findings: [],
      notApplicable: ALL,
      warnings: [],
    });
  });

  it.each(FAMILY_IDS)(
    'un élément de la famille « %s » bloque ses critères, et eux seuls',
    (family) => {
      const result = inventoryToDetectorResult([frame({ [family]: 1 })]);
      expect(result.notApplicable).toEqual(without(family));
    },
  );

  it('plusieurs familles présentes : chacune bloque les siennes', () => {
    const result = inventoryToDetectorResult([frame({ images: 3, links: 12 })]);
    expect(result.notApplicable).toEqual(without('images', 'links'));
  });

  it('un élément dans un cadre suffit : les cadres s’additionnent', () => {
    const result = inventoryToDetectorResult([
      frame({ frames: 1 }),
      frame({ links: 1 }, 'http://127.0.0.1/cadre.html'),
    ]);
    expect(result.notApplicable).toEqual(without('frames', 'links'));
  });

  it('famille absente de l’inventaire d’un cadre : jamais proposée (prudence)', () => {
    const partial: FrameInventory = {
      ok: true,
      url: 'http://127.0.0.1/page.html',
      counts: Object.fromEntries(FAMILY_IDS.filter((id) => id !== 'tables').map((id) => [id, 0])),
    };
    expect(inventoryToDetectorResult([partial]).notApplicable).toEqual(without('tables'));
  });

  it('un cadre en échec : aucune proposition, un avertissement avec son URL et la cause', () => {
    const result = inventoryToDetectorResult([
      frame(),
      { ok: false, url: 'http://127.0.0.1/cadre.html', message: 'Frame was detached' },
    ]);
    expect(result.findings).toEqual([]);
    expect(result.notApplicable).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('http://127.0.0.1/cadre.html');
    expect(result.warnings[0]).toContain('Frame was detached');
  });

  it('deux cadres en échec : un avertissement chacun', () => {
    const result = inventoryToDetectorResult([
      { ok: false, url: 'http://127.0.0.1/a.html', message: 'a' },
      { ok: false, url: 'http://127.0.0.1/b.html', message: 'b' },
    ]);
    expect(result.notApplicable).toEqual([]);
    expect(result.warnings).toHaveLength(2);
  });

  it('aucun cadre inventorié : aucune proposition', () => {
    expect(inventoryToDetectorResult([]).notApplicable).toEqual([]);
  });

  it('même entrée, même sortie ; l’entrée n’est pas modifiée', () => {
    const input = [frame({ images: 1 }), frame({}, 'http://127.0.0.1/cadre.html')];
    const copy = structuredClone(input);
    expect(inventoryToDetectorResult(input)).toEqual(inventoryToDetectorResult(input));
    expect(input).toEqual(copy);
  });
});
