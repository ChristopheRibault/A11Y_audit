import type { DetectorResult, Evidence, Finding } from '../../../model/index.ts';
import { truncateExcerpt } from '../../excerpt.ts';
import { NEW_WINDOW_DETECTOR_ID } from './ids.ts';
import type { NewWindowProbe, OpenedWindow } from './probe.ts';

function finding(window: OpenedWindow, total: string): Finding {
  const url: Evidence = {
    kind: 'excerpt',
    label: 'URL de la fenêtre',
    value: truncateExcerpt(window.url),
  };
  const base = { criterion: '13.2', test: '13.2.1', detector: NEW_WINDOW_DETECTOR_ID } as const;
  const { element } = window;
  if (window.moment === 'load' || element === null) {
    return {
      ...base,
      ruleId: 'new-window-on-load',
      level: 'certain',
      message: `Une nouvelle fenêtre s'ouvre sans action de l'utilisateur, au chargement de la page : ${window.url}${total}.`,
      evidence: [url],
    };
  }
  return {
    ...base,
    ruleId: 'new-window-on-focus',
    level: 'review',
    message: `Une nouvelle fenêtre s'ouvre à la prise de focus de <${element.tag}> « ${element.name || element.selector} » : ${window.url}${total}.`,
    evidence: [{ kind: 'element', selector: element.selector, html: element.html }, url],
  };
}

/** Relevé → constats 13.2 : `certain` au chargement, `review` à la prise de focus. Pure. */
export function analyzeNewWindows(probe: NewWindowProbe): DetectorResult {
  const total =
    probe.windowsTotal > probe.windows.length
      ? ` (${probe.windowsTotal} fenêtres ouvertes, ${probe.windows.length} relevées)`
      : '';
  return {
    findings: probe.windows.map((window) => finding(window, total)),
    notApplicable: [],
    warnings: [],
  };
}
