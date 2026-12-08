import type { CriterionId, DetectorResult } from '../../../model/index.ts';
import { compareCriterionIds } from '../../../referential/index.ts';

/** Famille d'éléments : sa présence rend applicables les critères associés. */
export interface InventoryFamily {
  id: string;
  /** Sélecteur CSS des éléments concernés. */
  selector: string;
  criteria: readonly CriterionId[];
}

/** Inventaire d'un cadre : nombre d'éléments par famille, ou échec. */
export type FrameInventory =
  | { ok: true; url: string; counts: Readonly<Record<string, number>> }
  | { ok: false; url: string; message: string };

const roles = (...names: string[]): string => names.map((name) => `[role~="${name}"]`).join(', ');

/**
 * Familles d'éléments et critères qu'elles rendent applicables (spec 1.7, §4.2). Éléments repris des tests
 * officiels ; dans le doute, un élément de plus (un cadre peut porter un lecteur, un bouton un formulaire).
 */
export const INVENTORY_FAMILIES: readonly InventoryFamily[] = [
  {
    id: 'images',
    selector: `img, svg, area, input[type="image" i], object, embed, canvas, ${roles('img')}`,
    criteria: ['1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '1.9'],
  },
  { id: 'frames', selector: 'iframe, frame', criteria: ['2.1', '2.2'] },
  {
    // Médias temporels seulement : 4.8, 4.9, 4.12 et 4.13 (non temporels) ne sont jamais proposés.
    id: 'media',
    selector: 'video, audio, object, embed, iframe, frame, bgsound',
    criteria: ['4.1', '4.2', '4.3', '4.4', '4.5', '4.6', '4.7', '4.10', '4.11'],
  },
  {
    id: 'tables',
    selector: `table, ${roles('table', 'grid', 'treegrid')}`,
    criteria: ['5.1', '5.2', '5.3', '5.4', '5.5', '5.6', '5.7', '5.8'],
  },
  { id: 'links', selector: `a[href], area[href], ${roles('link')}`, criteria: ['6.1', '6.2'] },
  {
    id: 'forms',
    selector: [
      'form',
      'input:not([type="hidden" i])',
      'select',
      'textarea',
      'button',
      '[contenteditable]:not([contenteditable="false" i])',
      roles(
        'textbox',
        'searchbox',
        'combobox',
        'listbox',
        'checkbox',
        'radio',
        'switch',
        'slider',
        'spinbutton',
        'button',
      ),
    ].join(', '),
    criteria: [
      '11.1',
      '11.2',
      '11.3',
      '11.4',
      '11.5',
      '11.6',
      '11.7',
      '11.8',
      '11.9',
      '11.10',
      '11.11',
      '11.12',
      '11.13',
    ],
  },
];

/**
 * Exécuté dans un cadre (passé à `frame.evaluate`) : nombre d'éléments de chaque famille, affichés ou non,
 * racines fantômes ouvertes comprises (parcours par file, sans fonction imbriquée nommée).
 */
export function countElements(selectors: Readonly<Record<string, string>>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const id of Object.keys(selectors)) counts[id] = 0;
  const roots: (Document | ShadowRoot)[] = [document];
  // L'itérateur d'un tableau voit les éléments ajoutés pendant le parcours.
  for (const root of roots) {
    for (const [id, selector] of Object.entries(selectors)) {
      counts[id] = (counts[id] ?? 0) + root.querySelectorAll(selector).length;
    }
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot) roots.push(element.shadowRoot);
    }
  }
  return counts;
}

type FailedFrame = Extract<FrameInventory, { ok: false }>;

/**
 * Inventaires des cadres → propositions « non applicable », dans l'ordre du référentiel. Pure.
 * Prudence : un cadre en échec, aucun cadre, ou une famille non comptée empêchent toute proposition.
 */
export function inventoryToDetectorResult(frames: readonly FrameInventory[]): DetectorResult {
  const failed = frames.filter((frame): frame is FailedFrame => !frame.ok);
  if (failed.length > 0) {
    return {
      findings: [],
      notApplicable: [],
      warnings: failed.map(
        (frame) =>
          `Inventaire impossible dans le cadre ${frame.url} : ${frame.message}. Aucune proposition « non applicable » pour la page.`,
      ),
    };
  }
  if (frames.length === 0) return { findings: [], notApplicable: [], warnings: [] };

  // Une famille absente des comptes d'un cadre est réputée présente.
  const isPresent = (family: InventoryFamily): boolean =>
    frames.some((frame) => frame.ok && (frame.counts[family.id] ?? 1) > 0);
  const notApplicable = INVENTORY_FAMILIES.filter((family) => !isPresent(family))
    .flatMap((family) => family.criteria)
    .sort(compareCriterionIds);
  return { findings: [], notApplicable, warnings: [] };
}
