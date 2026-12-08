import type { DetectorResult, Evidence, Finding } from '../../../model/index.ts';
import { KEYBOARD_DETECTOR_ID } from './ids.ts';
import type { FocusTarget, KeyboardWalk, WalkEnd } from './walk.ts';

/** Constats 7.3 « non atteint » relevés au plus. */
export const MAX_UNREACHED_FINDINGS = 10;

export interface AnalyzeOptions {
  /** Référence de la capture prise au moment du piège ou de la boucle. */
  screenshotRef?: string;
}

const NOT_SEARCHED = 'éléments non atteints non recherchés (7.3).';

/** Nom lisible d'un élément, ou son sélecteur s'il n'en a pas. */
const label = (target: FocusTarget): string => target.name || target.selector;

const elementEvidence = (target: FocusTarget): Evidence => ({
  kind: 'element',
  selector: target.selector,
  html: target.html,
});

function finding(
  target: FocusTarget,
  fields: Pick<Finding, 'criterion' | 'test' | 'ruleId' | 'level' | 'message'>,
  screenshotRef?: string,
): Finding {
  const evidence: Evidence[] = [elementEvidence(target)];
  if (screenshotRef !== undefined) evidence.push({ kind: 'screenshot', ref: screenshotRef });
  return { ...fields, detector: KEYBOARD_DETECTOR_ID, evidence };
}

/** Message d'un élément qui retient Tab, selon la sortie trouvée. */
function stuckMessage(end: Extract<WalkEnd, { kind: 'stuck' }>): string {
  const name = label(end.at);
  const question = "À vérifier : l'utilisateur est-il informé de ce mécanisme ?";
  if (end.shiftTabExits)
    return `Tab bloqué sur « ${name} » ; Maj+Tab permet d'en sortir. ${question}`;
  if (end.escapeExits === true) {
    return `Tab et Maj+Tab bloqués sur « ${name} » ; Échap puis Tab permet d'en sortir. ${question}`;
  }
  return `Piège au clavier : le focus reste sur « ${name} » (Tab, Maj+Tab et Échap sans effet).`;
}

/** Constat 12.9 (test 12.9.1) selon la fin du parcours. */
function trapFindings(end: WalkEnd, screenshotRef?: string): Finding[] {
  if (end.kind === 'stuck') {
    const exits = end.shiftTabExits || end.escapeExits === true;
    const fields = { criterion: '12.9', test: '12.9.1', ruleId: 'keyboard-trap' } as const;
    const level = exits ? 'review' : 'certain';
    return [finding(end.at, { ...fields, level, message: stuckMessage(end) }, screenshotRef)];
  }
  if (end.kind === 'loop') {
    const message = `Boucle de focus : le parcours revient sur « ${label(end.at)} » sans repasser par le premier élément.`;
    const fields = {
      criterion: '12.9',
      test: '12.9.1',
      ruleId: 'focus-loop',
      level: 'review',
    } as const;
    return [finding(end.at, { ...fields, message }, screenshotRef)];
  }
  return [];
}

/** Constats 7.3 (indicatifs) d'un parcours complet : focus retiré (7.3.2), puis non atteints (7.3.1). */
function scriptFindings(walk: KeyboardWalk): Finding[] {
  // Le point de départ n'est pas ajouté : un tour complet y revient, il figure donc dans les appuis.
  const actives = walk.presses.flatMap((p) => (p.active === 'body' ? [] : [p.active]));
  const reachedUids = new Set(actives.map((t) => t.uid));
  const reachedGroups = new Set(
    actives.flatMap((t) => (t.radioGroup === undefined ? [] : [t.radioGroup])),
  );
  const reached = (t: FocusTarget) =>
    reachedUids.has(t.uid) || (t.radioGroup !== undefined && reachedGroups.has(t.radioGroup));

  // Focus reçu pendant un appui qui finit sur body : retiré par un script.
  const removed = new Map<number, FocusTarget>();
  for (const { active, focused } of walk.presses) {
    if (active !== 'body') continue;
    for (const t of focused) removed.set(t.uid, t);
  }
  const focusedUids = new Set(walk.presses.flatMap((p) => p.focused.map((t) => t.uid)));

  const removedFindings = [...removed.values()].map((t) =>
    finding(t, {
      criterion: '7.3',
      test: '7.3.2',
      ruleId: 'focus-removed',
      level: 'review',
      message: `Le focus est retiré de « ${label(t)} » dès qu'il le reçoit (le focus revient au document).`,
    }),
  );

  const missing = walk.expected.filter((t) => !reached(t) && !removed.has(t.uid));
  const total =
    missing.length > MAX_UNREACHED_FINDINGS
      ? ` (${missing.length} éléments concernés, ${MAX_UNREACHED_FINDINGS} relevés)`
      : '';
  const missingFindings = missing.slice(0, MAX_UNREACHED_FINDINGS).map((t) => {
    const moved = focusedUids.has(t.uid)
      ? ' : il reçoit le focus puis un script le déplace aussitôt'
      : '';
    return finding(t, {
      criterion: '7.3',
      test: '7.3.1',
      ruleId: 'focus-not-reached',
      level: 'review',
      message: `Élément focalisable jamais atteint avec Tab : <${t.tag}> « ${label(t)} »${moved}${total}.`,
    });
  });
  return [...removedFindings, ...missingFindings];
}

/** Avertissement d'un parcours incomplet (le 7.3 n'est pas analysé) ou sans élément atteint, ou `undefined`. */
function incompleteWarning(walk: KeyboardWalk): string | undefined {
  switch (walk.end.kind) {
    case 'stuck':
    case 'loop':
      return `Parcours clavier interrompu (piège ou boucle) : ${NOT_SEARCHED}`;
    case 'limit':
      return `Parcours clavier arrêté à la limite de ${walk.presses.length} appuis : ${NOT_SEARCHED}`;
    case 'frame':
      return `Le focus n'est pas ressorti du cadre « ${label(walk.end.at)} » : ${NOT_SEARCHED}`;
    case 'empty':
      return walk.expected.length === 0
        ? undefined
        : `Tab n'atteint aucun élément alors que ${walk.expected.length} sont attendus : la page n'est pas parcourable au clavier.`;
    case 'cycle':
      return undefined;
  }
}

/** Parcours → constats 12.9 et 7.3 (indicatifs), avertissements. Pure. */
export function analyzeKeyboardWalk(
  walk: KeyboardWalk,
  options: AnalyzeOptions = {},
): DetectorResult {
  const warnings: string[] = [];
  if (walk.frames > 0) {
    warnings.push(`${walk.frames} cadre(s) : leur contenu n'est pas parcouru au clavier.`);
  }
  if (walk.modal !== null) {
    warnings.push(
      'Boîte de dialogue modale ouverte au chargement : seul son contenu est parcouru.',
    );
  }
  const incomplete = incompleteWarning(walk);
  if (incomplete !== undefined) warnings.push(incomplete);

  const findings = [
    ...trapFindings(walk.end, options.screenshotRef),
    // Tour complet, ou aucun élément atteint (tous les attendus sont alors « non atteints »).
    ...(walk.end.kind === 'cycle' || walk.end.kind === 'empty' ? scriptFindings(walk) : []),
  ];
  return { findings, notApplicable: [], warnings };
}
