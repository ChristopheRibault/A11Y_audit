/** Mode de débordement d'un axe : clip (hidden, clip), scroll (auto, scroll), visible. */
export type OverflowMode = 'clip' | 'scroll' | 'visible';

export interface AxisMeasure {
  mode: OverflowMode;
  /** scrollHeight − clientHeight (ou largeur), en px. */
  excess: number;
}

/** Mesure brute d'une boîte de texte (relevé dans la page). */
export interface BoxMeasure {
  uid: number;
  /** uid de l'ancêtre mesuré le plus proche (racines fantômes franchies), ou null. */
  container: number | null;
  vertical: AxisMeasure;
  horizontal: AxisMeasure;
}

/** Débordement apparu avec la transformation. */
export interface OverflowCandidate {
  uid: number;
  axis: 'vertical' | 'horizontal';
  mode: 'clip' | 'visible';
  /** px, arrondi. */
  excess: number;
}

type Axis = OverflowCandidate['axis'];

export interface NewOverflowsOptions {
  /** Retenir un débordement horizontal visible (défaut : oui ; le zoom passe `false`, spec 2.8 §3). */
  horizontalVisible?: boolean;
}

/** Axe retenu : excédent de plus de 1 px après, pas avant, et boîte qui ne défile pas. */
function isNewOnAxis(
  after: BoxMeasure,
  before: BoxMeasure,
  axis: Axis,
  horizontalVisible: boolean,
): boolean {
  const now = after[axis];
  if (!horizontalVisible && axis === 'horizontal' && now.mode === 'visible') return false;
  return now.mode !== 'scroll' && now.excess > 1 && !(before[axis].excess > 1);
}

/** Débordement nouveau d'une boîte, sur l'axe du plus grand excédent (vertical à égalité). */
function candidate(
  after: BoxMeasure,
  before: BoxMeasure,
  horizontalVisible: boolean,
): OverflowCandidate | null {
  const axes = (['vertical', 'horizontal'] as const).filter((axis) =>
    isNewOnAxis(after, before, axis, horizontalVisible),
  );
  const [first, second] = axes;
  if (first === undefined) return null;
  const axis = second !== undefined && after[second].excess > after[first].excess ? second : first;
  const { mode, excess } = after[axis];
  return {
    uid: after.uid,
    axis,
    mode: mode === 'clip' ? 'clip' : 'visible',
    excess: Math.round(excess),
  };
}

/**
 * Débordements nouveaux (spec 2.6 §4, 2.8 §2 et §3), dans l'ordre de `after`. Un élément absent de
 * `before` (apparu avec la transformation : mise en page de cette largeur) est ignoré. Pure.
 */
export function newOverflows(
  before: BoxMeasure[],
  after: BoxMeasure[],
  { horizontalVisible = true }: NewOverflowsOptions = {},
): OverflowCandidate[] {
  const previous = new Map(before.map((box) => [box.uid, box]));
  const candidates = after.flatMap((box) => {
    const old = previous.get(box.uid);
    return old === undefined ? [] : (candidate(box, old, horizontalVisible) ?? []);
  });
  const containerOf = new Map(after.map((box) => [box.uid, box.container]));
  const retained = new Set(candidates.map((c) => c.uid));
  /** Un élément retenu a-t-il `uid` parmi ses ancêtres mesurés ? */
  const containsRetained = (uid: number): boolean =>
    [...retained].some((other) => {
      for (let node = containerOf.get(other); node != null; node = containerOf.get(node)) {
        if (node === uid) return true;
      }
      return false;
    });
  // Une boîte qui déborde à cause d'un élément retenu est écartée ; une boîte qui coupe est gardée.
  return candidates.filter((c) => c.mode === 'clip' || !containsRetained(c.uid));
}
