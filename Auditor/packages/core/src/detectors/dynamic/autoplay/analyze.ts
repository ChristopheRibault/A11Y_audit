import type { DetectorResult, Evidence, Finding } from '../../../model/index.ts';
import { truncateExcerpt } from '../../excerpt.ts';
import { AUTOPLAY_DETECTOR_ID } from './ids.ts';
import type { AutoplayCandidate, AutoplayProbe } from './probe.ts';

/** Durée au-delà de laquelle un son doit pouvoir être arrêté (s). */
export const AUTOPLAY_MAX_SECONDS = 3;
export const MAX_AUTOPLAY_FINDINGS = 10;

/** Muet, court sans boucle, ou arrêtable par des contrôles natifs : conforme au test 4.10.1. */
const isExcused = (c: AutoplayCandidate): boolean =>
  c.muted ||
  c.volume === 0 ||
  c.controls ||
  (!c.loop && c.duration !== null && c.duration <= AUTOPLAY_MAX_SECONDS);

/** Durée mesurable : connue, finie, sans boucle. */
const measurable = (c: AutoplayCandidate): c is AutoplayCandidate & { duration: number } =>
  !c.loop && c.duration !== null && Number.isFinite(c.duration);

/** « de 4 s », « de 4,5 s », « en boucle », « en continu », « de durée inconnue ». */
function soundOf(c: AutoplayCandidate): string {
  if (c.loop) return 'en boucle';
  if (c.duration === null) return 'de durée inconnue';
  if (!Number.isFinite(c.duration)) return 'en continu';
  return `de ${String(c.duration).replace('.', ',')} s`;
}

/** Dernier segment du chemin, décodé, sans paramètres ni fragment. */
function fileOf(src: string): string {
  const path = src.split(/[?#]/)[0] ?? '';
  const last = path.split('/').pop() ?? '';
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
}

function finding(c: AutoplayCandidate, total: string): Finding {
  const evidence: Evidence[] = [];
  if (c.element !== null) {
    evidence.push({ kind: 'element', selector: c.element.selector, html: c.element.html });
  }
  if (measurable(c)) {
    evidence.push({
      kind: 'measure',
      name: 'durée',
      value: c.duration,
      unit: 's',
      expected: '≤ 3',
    });
  }
  if (c.src !== '')
    evidence.push({ kind: 'excerpt', label: 'Source', value: truncateExcerpt(c.src) });
  const base = {
    criterion: '4.10',
    test: '4.10.1',
    detector: AUTOPLAY_DETECTOR_ID,
    level: 'review',
    evidence,
  } as const;
  if (c.trigger === 'attribute' && c.element !== null) {
    return {
      ...base,
      ruleId: 'autoplay-sound',
      message: `<${c.element.tag}> lance un son ${soundOf(c)} sans action de l'utilisateur (attribut autoplay), sans contrôle natif pour l'arrêter${total}.`,
    };
  }
  const source = c.src === '' ? 'source inconnue' : fileOf(c.src);
  return {
    ...base,
    ruleId: 'autoplay-sound-script',
    message: `Un son ${soundOf(c)} est lancé par script au chargement (${source}), sans contrôle natif pour l'arrêter${total}.`,
  };
}

/** Relevé → constats 4.10, toujours `review`. Pure. */
export function analyzeAutoplay(probe: AutoplayProbe): DetectorResult {
  const retained = probe.candidates.filter((c) => !isExcused(c));
  const kept = retained.slice(0, MAX_AUTOPLAY_FINDINGS);
  const total =
    retained.length > kept.length
      ? ` (${retained.length} sons concernés, ${kept.length} relevés)`
      : '';
  return { findings: kept.map((c) => finding(c, total)), notApplicable: [], warnings: [] };
}
