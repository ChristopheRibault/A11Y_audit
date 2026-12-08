import type { Detector } from '../../../model/index.ts';
import {
  countElements,
  INVENTORY_FAMILIES,
  inventoryToDetectorResult,
  type FrameInventory,
} from './inventory.ts';

export const DOM_INVENTORY_DETECTOR_ID = 'dom-inventory';

/** Version de l'inventaire : augmentée à chaque changement des familles ou des règles. */
const DOM_INVENTORY_VERSION = '1.0.0';

const SELECTORS: Readonly<Record<string, string>> = Object.fromEntries(
  INVENTORY_FAMILIES.map((family) => [family.id, family.selector]),
);

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'erreur inattendue';
}

/**
 * Détecteur d'inventaire du DOM : propose « non applicable » quand aucun élément concerné n'existe,
 * dans aucun cadre. Ne couvre aucun critère. Un échec dans le document principal fait échouer le détecteur ;
 * dans un sous-cadre, il empêche toute proposition (avertissement).
 */
export function createDomInventoryDetector(): Detector {
  return {
    id: DOM_INVENTORY_DETECTOR_ID,
    version: DOM_INVENTORY_VERSION,
    kind: 'static',
    criteria: [],
    async run({ page }) {
      const main = page.mainFrame();
      const inventories: FrameInventory[] = [
        { ok: true, url: main.url(), counts: await main.evaluate(countElements, SELECTORS) },
      ];
      for (const frame of page.frames()) {
        if (frame === main) continue;
        try {
          const counts = await frame.evaluate(countElements, SELECTORS); // NOSONAR : séquentiel voulu
          inventories.push({ ok: true, url: frame.url(), counts });
        } catch (error) {
          inventories.push({ ok: false, url: frame.url(), message: messageOf(error) });
        }
      }
      return inventoryToDetectorResult(inventories);
    },
  };
}
