import { AxeBuilder } from '@axe-core/playwright';
import axe, { type AxeResults } from 'axe-core';
import frLocale from 'axe-core/locales/fr.json' with { type: 'json' };
import type { Page } from 'playwright-core';

/**
 * Source d'axe-core suivie de sa configuration en français. `AxeBuilder` l'injecte dans chaque cadre
 * de la page et dans la page vierge où il assemble les résultats : les messages y sont donc traduits.
 */
const AXE_SOURCE_FR = `${axe.source};axe.configure({ locale: ${JSON.stringify(frLocale)} });`;

/**
 * Exécute axe-core (jeu de règles par défaut, messages en français) dans la page, sans la modifier.
 * Seuls `violations` et `incomplete` sont détaillés ; `passes` et `inapplicable` listent les règles.
 * Rejeté si axe ne peut pas s'exécuter (page fermée, injection impossible…).
 */
export function runAxe(page: Page): Promise<AxeResults> {
  return new AxeBuilder({ page, axeSource: AXE_SOURCE_FR })
    .options({ resultTypes: ['violations', 'incomplete'] })
    .analyze();
}
