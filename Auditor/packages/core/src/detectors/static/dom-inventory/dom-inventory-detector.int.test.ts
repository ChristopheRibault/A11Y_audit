import { describe, expect, it } from 'vitest';
import type { CriterionId } from '../../../model/index.ts';
import { compareCriterionIds } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { createDomInventoryDetector } from './dom-inventory-detector.ts';

// Créé à chaque usage : une erreur de création fait échouer le test, pas le chargement du fichier.
const detector = () => createDomInventoryDetector();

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
const ALL = Object.values(FAMILY_CRITERIA).flat().sort(compareCriterionIds);

function without(families: readonly string[]): CriterionId[] {
  const blocked = new Set(families.flatMap((family) => FAMILY_CRITERIA[family] ?? []));
  return ALL.filter((criterion) => !blocked.has(criterion));
}

async function audit(path: string) {
  const fixture = await useDetectorContext(path);
  const result = await detector().run(fixture.ctx);
  return { fixture, result };
}

/** Fixture → familles présentes (donc non proposées « non applicable »). */
const cases: { fixture: string; present: string[] }[] = [
  { fixture: 'inventory/empty.html', present: [] },
  { fixture: 'inventory/images.html', present: ['images'] },
  // Un cadre peut contenir un lecteur : il bloque aussi les médias.
  { fixture: 'inventory/frames.html', present: ['frames', 'media'] },
  { fixture: 'inventory/media.html', present: ['media'] },
  { fixture: 'inventory/tables.html', present: ['tables'] },
  { fixture: 'inventory/links.html', present: ['links'] },
  // Un bouton, même hors formulaire, suffit.
  { fixture: 'inventory/forms.html', present: ['forms'] },
  // Masqué (display: none) : compté quand même.
  { fixture: 'inventory/hidden.html', present: ['images'] },
  // Le lien n'existe que dans le cadre.
  { fixture: 'inventory/frame-with-link.html', present: ['frames', 'media', 'links'] },
  // Le tableau n'existe que dans une racine fantôme ouverte.
  { fixture: 'inventory/shadow.html', present: ['tables'] },
  // Page réelle de 1.3 : img, input image, form, object, area avec href.
  { fixture: 'axe/images.html', present: ['images', 'media', 'links', 'forms'] },
];

describe('détecteur dom-inventory : propositions « non applicable »', () => {
  it.each(cases)('$fixture', async ({ fixture, present }) => {
    const { result } = await audit(fixture);
    expect(result).toEqual({ findings: [], notApplicable: without(present), warnings: [] });
  });
});

describe('détecteur dom-inventory : exécution', () => {
  it('ne modifie pas la page', async () => {
    const { page, ctx } = await useDetectorContext('inventory/frame-with-link.html');
    const urlBefore = page.url();
    const domBefore = await page.content();
    await detector().run(ctx);
    expect(page.url()).toBe(urlBefore);
    expect(await page.content()).toBe(domBefore);
    expect(page.context().pages()).toEqual([page]);
  });

  it('n’envoie aucune requête hors du serveur de fixtures', async () => {
    const { fixture } = await audit('inventory/frame-with-link.html');
    expect(fixture.blockedRequests).toEqual([]);
  });

  it('page fermée : run est rejeté', async () => {
    const { page, ctx } = await useDetectorContext('inventory/empty.html');
    await page.close();
    await expect(detector().run(ctx)).rejects.toThrow();
  });
});
