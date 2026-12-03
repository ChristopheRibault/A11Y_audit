import type { Page } from 'playwright';
import type { Finding } from '../types.js';
import { skipLinkStateScript } from './browser-scripts.js';
import type { KeyboardWalk, KeyStep, SkipLinkCheck } from './types.js';

const SKIP_LINK_WINDOW = 5; // un lien d'évitement doit figurer parmi les premiers éléments atteints

/** Lien d'ancre interne (href="#…") parmi les premiers éléments atteints avec Tab. */
export function findSkipLinkCandidate(steps: KeyStep[]): KeyStep | undefined {
  return steps.slice(0, SKIP_LINK_WINDOW).find((s) => s.tag === 'a' && !!s.href && s.href.length > 1 && s.href.startsWith('#'));
}

/** Active le lien d'évitement au clavier (Entrée) et vérifie que sa cible existe et est amenée à l'écran. */
export async function checkSkipLink(page: Page, steps: KeyStep[]): Promise<SkipLinkCheck | null> {
  const candidate = findSkipLinkCandidate(steps);
  if (!candidate) return null;

  const before = (await page.evaluate(skipLinkStateScript(candidate.uid))) as Omit<SkipLinkCheck, 'uid'>;
  if (!before.targetExists) return { uid: candidate.uid, ...before };

  await page.evaluate(`(() => { window.scrollTo(0, 0); window.__a11y.byUid(${candidate.uid}).focus(); })()`);
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500); // laisse finir un éventuel défilement animé
  const after = (await page.evaluate(skipLinkStateScript(candidate.uid))) as Omit<SkipLinkCheck, 'uid'>;
  return { uid: candidate.uid, ...after };
}

/** Critère 12.7. Pur : ne dépend que des données collectées. */
export function analyzeSkipLink(walk: KeyboardWalk): Finding[] {
  if (walk.steps.length === 0) return [];
  const candidate = findSkipLinkCandidate(walk.steps);

  if (!candidate) {
    const first = walk.steps[0];
    return [
      {
        id: 'dyn-skip-1',
        criterion: '12.7',
        source: 'dynamic',
        level: 'review',
        status: 'a_verifier',
        message: `Aucun lien d’évitement parmi les ${SKIP_LINK_WINDOW} premiers éléments atteints au clavier.`,
        selector: first.selector,
        reason: `Premier élément atteint avec Tab : <${first.tag}> « ${first.name} ». Le RGAA attend un lien d’évitement ou d’accès rapide vers le contenu principal ; à confirmer selon la structure de la page.`,
        recommendation: 'Ajouter en tout début de page un lien <a href="#contenu">Aller au contenu</a> pointant vers l’id de la zone principale.',
      },
    ];
  }

  const check = walk.skipLink;
  if (!check) return [];

  if (!check.targetExists) {
    return [
      {
        id: 'dyn-skip-1',
        criterion: '12.7',
        source: 'dynamic',
        level: 'certain',
        status: 'non_conforme',
        message: `Le lien d’évitement « ${candidate.name} » pointe vers ${check.href}, introuvable dans la page.`,
        selector: candidate.selector,
        recommendation: 'Ajouter l’attribut id correspondant sur la zone de contenu principal.',
      },
    ];
  }

  if (!check.inView && !check.focusInside) {
    return [
      {
        id: 'dyn-skip-1',
        criterion: '12.7',
        source: 'dynamic',
        level: 'review',
        status: 'a_verifier',
        message: `L’activation du lien d’évitement « ${candidate.name} » ne semble pas amener ${check.href} à l’écran.`,
        selector: candidate.selector,
        reason: 'Après Entrée, la cible n’est ni visible dans la fenêtre ni porteuse du focus.',
      },
    ];
  }

  return [];
}
