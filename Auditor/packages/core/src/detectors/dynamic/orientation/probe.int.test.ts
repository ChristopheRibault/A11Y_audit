import { describe, expect, it } from 'vitest';
import { MAX_EXCERPT_LENGTH } from '../../../model/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import {
  ORIENTATION_EXCERPT_LENGTH,
  ORIENTATION_LANDSCAPE,
  ORIENTATION_PORTRAIT,
  probeOrientation,
  type OrientationMeasure,
} from './probe.ts';

async function probe(name: string) {
  const { page } = await useDetectorContext(`orientation/${name}`);
  return { page, ...(await probeOrientation(page)) };
}

const rotatedOf = (measure: OrientationMeasure) =>
  measure.rotated.map((r) => [r.element.selector, r.angle]);

const MESSAGE = 'Tournez votre appareil';

describe('probeOrientation : texte visible', () => {
  it('page adaptative : texte dans les deux orientations, menu replié en portrait (plus de la moitié)', async () => {
    const { probe: result } = await probe('healthy.html');
    expect(result.landscape.textLength).toBeGreaterThan(200);
    expect(result.portrait.textLength).toBeGreaterThanOrEqual(result.landscape.textLength / 2);
    expect(result.portrait.textLength).toBeLessThan(result.landscape.textLength);
    expect(rotatedOf(result.landscape)).toEqual([]);
    expect(rotatedOf(result.portrait)).toEqual([]);
  });

  it('extrait : début du texte, tronqué à la longueur commune', async () => {
    const { probe: result } = await probe('healthy.html');
    expect(result.landscape.textExcerpt).toHaveLength(ORIENTATION_EXCERPT_LENGTH);
    expect(result.landscape.textExcerpt.endsWith('…')).toBe(true);
    // Le bouton « Menu », masqué en paysage, n'est pas lu.
    expect(result.landscape.textExcerpt.startsWith('Accueil')).toBe(true);
  });

  it('contenu masqué en portrait : seul le message reste (espaces ramenés)', async () => {
    const { probe: result } = await probe('lock-message.html');
    expect(result.portrait.textExcerpt).toBe(MESSAGE);
    expect(result.portrait.textLength).toBe(MESSAGE.length);
    expect(result.landscape.textExcerpt.startsWith('Contenu bloqué en portrait')).toBe(true);
  });

  it.each(['lock-opacity.html', 'lock-narrow.html'])(
    '%s : contenu transparent ou de largeur nulle en portrait, non compté',
    async (fixture) => {
      const { probe: result } = await probe(fixture);
      expect(result.portrait.textExcerpt).toBe(MESSAGE);
    },
  );

  it('contenu masqué en paysage', async () => {
    const { probe: result } = await probe('lock-landscape.html');
    expect(result.landscape.textExcerpt).toBe(`${MESSAGE} en mode portrait`);
    expect(result.portrait.textLength).toBeGreaterThan(200);
  });

  it('contenu masqué par un script (matchMedia, appliqué à l’image suivante)', async () => {
    const { probe: result } = await probe('script-lock.html');
    expect(result.portrait.textExcerpt).toBe(MESSAGE);
    expect(result.landscape.textLength).toBeGreaterThan(200);
  });

  it('texte d’une racine fantôme ouverte compté', async () => {
    const { probe: result } = await probe('shadow.html');
    expect(result.landscape.textExcerpt.startsWith('Contenu dans une racine fantôme')).toBe(true);
    expect(result.landscape.textLength).toBeGreaterThan(150);
    expect(result.portrait.textExcerpt).toBe(MESSAGE);
  });

  it('dessin sans texte : rien dans les deux orientations', async () => {
    const { probe: result } = await probe('canvas.html');
    expect([result.landscape.textLength, result.landscape.textExcerpt]).toEqual([0, '']);
    expect([result.portrait.textLength, result.portrait.textExcerpt]).toEqual([0, '']);
  });
});

describe('probeOrientation : éléments pivotés', () => {
  it('page courte pivotée : html désigné quelle que soit sa taille, extrait tronqué', async () => {
    const { probe: result } = await probe('rotated-short.html');
    expect(rotatedOf(result.portrait)).toEqual([['html', 90]]);
    expect(result.portrait.rotated[0]?.element.html).toHaveLength(MAX_EXCERPT_LENGTH);
  });

  it('html pivoté de 1.5708rad (90° à 1° près) en portrait ; main pivoté à l’intérieur non désigné', async () => {
    const { probe: result } = await probe('rotated.html');
    expect(rotatedOf(result.landscape)).toEqual([]);
    expect(rotatedOf(result.portrait)).toEqual([['html', 90]]);
  });

  it('propriété rotate: -1.5708rad en paysage : 270° (à 1° près) ; petit badge pivoté non désigné', async () => {
    const { probe: result } = await probe('rotated-element.html');
    expect(rotatedOf(result.landscape)).toEqual([['#app', 270]]);
    expect(rotatedOf(result.portrait)).toEqual([]);
  });
});

describe('probeOrientation : fenêtres et captures', () => {
  it('paysage 844 × 390, puis portrait 390 × 844 ; la page reste en portrait', async () => {
    const { page, probe: result } = await probe('healthy.html');
    expect(result.landscape.viewport).toEqual(ORIENTATION_LANDSCAPE);
    expect(result.portrait.viewport).toEqual(ORIENTATION_PORTRAIT);
    expect(page.viewportSize()).toEqual(ORIENTATION_PORTRAIT);
  });

  it('une capture de la fenêtre par orientation', async () => {
    const { screenshots } = await probe('healthy.html');
    const size = (png: Uint8Array) => {
      const buffer = Buffer.from(png);
      return [buffer.readUInt32BE(16), buffer.readUInt32BE(20)];
    };
    expect(size(screenshots.landscape)).toEqual([844, 390]);
    expect(size(screenshots.portrait)).toEqual([390, 844]);
  });
});
