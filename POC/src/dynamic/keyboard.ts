import type { Page } from 'playwright';
import type { Finding } from '../types.js';
import { DESCRIBE_ACTIVE_SCRIPT, KEYBOARD_SETUP_SCRIPT, RESET_FOCUS_SCRIPT } from './browser-scripts.js';
import type { KeyboardWalk, KeyStep, ProbeResult, WalkEnd } from './types.js';

const MAX_STEPS = 400;
const MAX_UNREACHED_REPORTED = 10;

/** Parcourt la page à la touche Tab et relève chaque élément qui reçoit le focus. */
export async function walkKeyboard(page: Page): Promise<KeyboardWalk> {
  const setup = (await page.evaluate(KEYBOARD_SETUP_SCRIPT)) as { expected: KeyStep[]; iframes: number };
  await page.evaluate(RESET_FOCUS_SCRIPT);

  const steps: KeyStep[] = [];
  const visited = new Set<number>();
  const limit = Math.min(setup.expected.length + 20, MAX_STEPS);
  let endedBy: WalkEnd = 'limit';
  let trapAt: KeyStep | null = null;
  let prev = -2;
  let same = 0;
  let iframeRepeats = 0;

  for (let i = 0; i < limit; i++) {
    await page.keyboard.press('Tab');
    const s = (await page.evaluate(DESCRIBE_ACTIVE_SCRIPT)) as KeyStep;

    if (s.isBody) {
      endedBy = 'body'; // le focus a quitté le contenu : fin naturelle du parcours
      break;
    }
    if (s.uid === prev) {
      if (s.isIframe) {
        // Le focus parcourt l'intérieur d'un cadre : on ne sait pas l'analyser, on laisse passer quelques appuis.
        if (++iframeRepeats > 30) break;
        continue;
      }
      if (++same >= 2) {
        endedBy = 'trap';
        trapAt = s;
        break;
      }
      continue;
    }
    same = 0;
    steps.push(s);

    if (visited.has(s.uid)) {
      if (s.uid === steps[0].uid) {
        endedBy = 'cycle'; // retour au premier élément : le tour est complet
      } else {
        endedBy = 'loop'; // retour sur un élément intermédiaire : le focus tourne en rond
        trapAt = s;
      }
      steps.pop(); // le doublon n'est pas une étape de plus
      break;
    }
    visited.add(s.uid);
    prev = s.uid;
  }

  return { expected: setup.expected, steps, endedBy, trapAt, iframes: setup.iframes, skipLink: null };
}

/** Critères 12.9 (pièges) et 7.3 (éléments focalisables non atteints). Pur : ne dépend que de la marche collectée. */
export function analyzeKeyboard(walk: KeyboardWalk): ProbeResult {
  const findings: Finding[] = [];
  const warnings: string[] = [];
  let n = 0;
  const id = () => `dyn-kbd-${++n}`;

  if (walk.iframes > 0) {
    warnings.push(`${walk.iframes} cadre(s) (iframe) présent(s) : leur contenu n’est pas parcouru au clavier par l’outil.`);
  }

  if (walk.endedBy === 'trap' && walk.trapAt) {
    const t = walk.trapAt;
    findings.push({
      id: id(),
      criterion: '12.9',
      source: 'dynamic',
      level: 'review',
      status: 'a_verifier',
      message: `Piège clavier probable : le focus reste sur « ${t.name || t.selector} » malgré des appuis répétés sur Tab.`,
      selector: t.selector,
      reason:
        'Le focus n’a pas bougé après deux appuis supplémentaires sur Tab. À vérifier : un composant peut retenir le focus s’il offre une sortie au clavier (ex. boîte de dialogue modale fermée par Échap).',
      recommendation: 'Vérifier que l’utilisateur peut quitter ce composant au clavier et que le gestionnaire de Tab ne bloque pas la navigation.',
    });
  }

  if (walk.endedBy === 'loop' && walk.trapAt) {
    const t = walk.trapAt;
    findings.push({
      id: id(),
      criterion: '12.9',
      source: 'dynamic',
      level: 'review',
      status: 'a_verifier',
      message: `Boucle de focus : le parcours revient sur « ${t.name || t.selector} » sans être repassé par le premier élément de la page.`,
      selector: t.selector,
      reason:
        'Typique d’un piège clavier, ou d’une boîte de dialogue modale ouverte (par exemple un bandeau de cookies) : les éléments hors de la boucle sont inaccessibles tant qu’elle est active.',
    });
  }

  if (walk.endedBy === 'limit') {
    warnings.push('Parcours clavier interrompu par la limite d’étapes : le résultat est partiel.');
  }

  // Éléments focalisables jamais atteints : seulement si le tour s'est terminé normalement.
  if (walk.endedBy === 'cycle' || walk.endedBy === 'body') {
    const reached = new Set(walk.steps.map((s) => s.uid));
    const missing = walk.expected.filter((e) => !reached.has(e.uid));
    for (const e of missing.slice(0, MAX_UNREACHED_REPORTED)) {
      findings.push({
        id: id(),
        criterion: '7.3',
        source: 'dynamic',
        level: 'review',
        status: 'a_verifier',
        message:
          `Élément focalisable non atteint avec Tab : <${e.tag}> « ${e.name || e.selector} »` +
          (missing.length > MAX_UNREACHED_REPORTED ? ` (${missing.length} éléments concernés, ${MAX_UNREACHED_REPORTED} affichés)` : ''),
        selector: e.selector,
        reason:
          'Cet élément devrait pouvoir recevoir le focus mais n’a pas été atteint pendant le parcours. Cause possible : un script qui détourne Tab, ou un composant à navigation par flèches (alors légitime).',
      });
    }
  }

  return { findings, warnings };
}
