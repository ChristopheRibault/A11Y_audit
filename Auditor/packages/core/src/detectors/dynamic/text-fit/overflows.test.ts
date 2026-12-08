import { describe, expect, it } from 'vitest';
import { newOverflows, type AxisMeasure, type BoxMeasure, type OverflowMode } from './overflows.ts';

const axis = (excess: number, mode: OverflowMode = 'clip'): AxisMeasure => ({ mode, excess });

function box(
  uid: number,
  vertical: AxisMeasure = axis(0),
  horizontal: AxisMeasure = axis(0),
  container: number | null = null,
): BoxMeasure {
  return { uid, container, vertical, horizontal };
}

describe('newOverflows : débordement nouveau', () => {
  it('excédent apparu après la transformation : retenu, axe et mode relevés', () => {
    expect(newOverflows([box(1)], [box(1, axis(32))])).toEqual([
      { uid: 1, axis: 'vertical', mode: 'clip', excess: 32 },
    ]);
  });

  it('axe horizontal, mode visible', () => {
    expect(newOverflows([box(1)], [box(1, axis(0), axis(11, 'visible'))])).toEqual([
      { uid: 1, axis: 'horizontal', mode: 'visible', excess: 11 },
    ]);
  });

  it('excédent arrondi', () => {
    expect(newOverflows([box(1)], [box(1, axis(12.6))])).toEqual([
      { uid: 1, axis: 'vertical', mode: 'clip', excess: 13 },
    ]);
  });

  it('élément absent avant (apparu avec la transformation) : comparé à une boîte sans excédent', () => {
    expect(newOverflows([], [box(7, axis(20))])).toEqual([
      { uid: 7, axis: 'vertical', mode: 'clip', excess: 20 },
    ]);
  });

  it('les deux axes : celui du plus grand excédent', () => {
    expect(newOverflows([box(1)], [box(1, axis(5), axis(40))])).toEqual([
      { uid: 1, axis: 'horizontal', mode: 'clip', excess: 40 },
    ]);
  });

  it('les deux axes à égalité : le vertical', () => {
    expect(newOverflows([box(1)], [box(1, axis(40), axis(40, 'visible'))])).toEqual([
      { uid: 1, axis: 'vertical', mode: 'clip', excess: 40 },
    ]);
  });

  it('dans l’ordre de la mesure après transformation', () => {
    const result = newOverflows([box(1), box(2)], [box(2, axis(10)), box(1, axis(10))]);
    expect(result.map((o) => o.uid)).toEqual([2, 1]);
  });
});

describe('newOverflows : écartés', () => {
  it('excédent déjà présent avant (texte masqué à dessein) : écarté', () => {
    expect(newOverflows([box(1, axis(30))], [box(1, axis(60))])).toEqual([]);
  });

  it('excédent de 2 px avant : déjà présent, écarté', () => {
    expect(newOverflows([box(1, axis(2))], [box(1, axis(30))])).toEqual([]);
  });

  it('déjà présent sur un axe, nouveau sur l’autre : retenu sur le nouveau', () => {
    expect(newOverflows([box(1, axis(30))], [box(1, axis(60), axis(8))])).toEqual([
      { uid: 1, axis: 'horizontal', mode: 'clip', excess: 8 },
    ]);
  });

  it('excédent de 1 px au plus : arrondi toléré', () => {
    expect(newOverflows([box(1)], [box(1, axis(1))])).toEqual([]);
  });

  it('excédent de 1 px avant, 1,5 px après : retenu (le seuil vaut pour l’après)', () => {
    expect(newOverflows([box(1, axis(1))], [box(1, axis(1.5))])).toEqual([
      { uid: 1, axis: 'vertical', mode: 'clip', excess: 2 },
    ]);
  });

  it('boîte défilante (auto, scroll) : contenu atteignable, écartée', () => {
    expect(newOverflows([box(1)], [box(1, axis(40, 'scroll'))])).toEqual([]);
  });

  it('axe défilant, autre axe coupé : retenu sur l’axe coupé', () => {
    expect(newOverflows([box(1)], [box(1, axis(40, 'scroll'), axis(6))])).toEqual([
      { uid: 1, axis: 'horizontal', mode: 'clip', excess: 6 },
    ]);
  });
});

describe('newOverflows : boîtes imbriquées', () => {
  it('boîte qui déborde (visible) et contient un élément retenu : écartée, le débordement vient de lui', () => {
    const after = [box(1, axis(12, 'visible')), box(2, axis(32, 'visible'), axis(0), 1)];
    expect(newOverflows([], after).map((o) => o.uid)).toEqual([2]);
  });

  it('descendant indirect (par un ancêtre mesuré sans excédent) : écartée aussi', () => {
    const after = [
      box(1, axis(12, 'visible')),
      box(2, axis(0), axis(0), 1),
      box(3, axis(32, 'visible'), axis(0), 2),
    ];
    expect(newOverflows([], after).map((o) => o.uid)).toEqual([3]);
  });

  it('boîte qui coupe (clip) et contient un élément retenu : gardée, le texte y est coupé', () => {
    const after = [box(1, axis(12)), box(2, axis(32, 'visible'), axis(0), 1)];
    expect(newOverflows([], after).map((o) => [o.uid, o.mode])).toEqual([
      [1, 'clip'],
      [2, 'visible'],
    ]);
  });

  it('boîte visible dont le descendant n’est pas retenu : gardée', () => {
    const after = [box(1, axis(12, 'visible')), box(2, axis(0), axis(0), 1)];
    expect(newOverflows([], after).map((o) => o.uid)).toEqual([1]);
  });
});
