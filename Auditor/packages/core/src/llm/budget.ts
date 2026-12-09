/** Plafond de coût d'un audit, partagé par tous les détecteurs IA. */
export interface LlmBudget {
  readonly maxUsd: number;
  readonly spentUsd: number;
  readonly remainingUsd: number;
  /** Dépense ≥ plafond : plus aucun appel. */
  readonly exhausted: boolean;
  add(costUsd: number): void;
}

/**
 * Budget contrôlé après coup : un appel est permis tant que la dépense est sous le plafond,
 * le dépassement est donc borné par le coût d'un seul appel.
 */
export function createLlmBudget(maxUsd: number): LlmBudget {
  if (!Number.isFinite(maxUsd) || maxUsd < 0) {
    throw new RangeError(`Plafond de coût invalide : ${maxUsd}.`);
  }
  let spent = 0;
  return {
    maxUsd,
    get spentUsd() {
      return spent;
    },
    get remainingUsd() {
      return Math.max(0, maxUsd - spent);
    },
    get exhausted() {
      return spent >= maxUsd;
    },
    add(costUsd: number) {
      if (!Number.isFinite(costUsd) || costUsd < 0) {
        throw new RangeError(`Coût invalide : ${costUsd}.`);
      }
      spent += costUsd;
    },
  };
}
