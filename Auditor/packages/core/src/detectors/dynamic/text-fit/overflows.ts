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

/** Axe retenu : excédent de plus de 1 px après, pas avant, et boîte qui ne défile pas. */
function isNewOnAxis(after: BoxMeasure, before: BoxMeasure | undefined, axis: Axis): boolean {
  const now = after[axis];
  return now.mode !== 'scroll' && now.excess > 1 && !((before?.[axis].excess ?? 0) > 1);
}

/** Débordement nouveau d'une boîte, sur l'axe du plus grand excédent (vertical à égalité). */
function candidate(after: BoxMeasure, before: BoxMeasure | undefined): OverflowCandidate | null {
  const axes = (['vertical', 'horizontal'] as const).filter((axis) =>
    isNewOnAxis(after, before, axis),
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

/** Débordements nouveaux (spec 2.6 §4), dans l'ordre de `after`. Pure. */
export function newOverflows(before: BoxMeasure[], after: BoxMeasure[]): OverflowCandidate[] {
  const previous = new Map(before.map((box) => [box.uid, box]));
  const candidates = after.flatMap((box) => candidate(box, previous.get(box.uid)) ?? []);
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
