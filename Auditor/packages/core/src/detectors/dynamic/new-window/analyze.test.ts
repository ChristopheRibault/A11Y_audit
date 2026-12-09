import { describe, expect, it } from 'vitest';
import type { FocusTarget } from '../focus-tool.ts';
import { analyzeNewWindows } from './analyze.ts';
import type { NewWindowProbe, OpenedWindow } from './probe.ts';

const URL_PUB = 'http://127.0.0.1:4000/new-window/pub.html';

const offres: FocusTarget = {
  uid: 3,
  selector: '#offres',
  tag: 'a',
  name: 'Offres',
  html: '<a href="#" id="offres">',
};

const atLoad = (url = URL_PUB): OpenedWindow => ({ moment: 'load', url, element: null });
const atFocus = (element: FocusTarget = offres, url = URL_PUB): OpenedWindow => ({
  moment: 'focus',
  url,
  element,
});

const probe = (windows: OpenedWindow[], windowsTotal = windows.length): NewWindowProbe => ({
  windows,
  windowsTotal,
});

describe('analyzeNewWindows : constats', () => {
  it('aucune fenêtre : aucun constat, aucun avertissement', () => {
    expect(analyzeNewWindows(probe([]))).toEqual({
      findings: [],
      notApplicable: [],
      warnings: [],
    });
  });

  it('au chargement : certain 13.2.1, URL citée en preuve', () => {
    expect(analyzeNewWindows(probe([atLoad()])).findings).toEqual([
      {
        criterion: '13.2',
        test: '13.2.1',
        detector: 'new-window',
        ruleId: 'new-window-on-load',
        level: 'certain',
        message: `Une nouvelle fenêtre s'ouvre sans action de l'utilisateur, au chargement de la page : ${URL_PUB}.`,
        evidence: [{ kind: 'excerpt', label: 'URL de la fenêtre', value: URL_PUB }],
      },
    ]);
  });

  it('à la prise de focus : review 13.2.1, élément et URL en preuve', () => {
    expect(analyzeNewWindows(probe([atFocus()])).findings).toEqual([
      {
        criterion: '13.2',
        test: '13.2.1',
        detector: 'new-window',
        ruleId: 'new-window-on-focus',
        level: 'review',
        message: `Une nouvelle fenêtre s'ouvre à la prise de focus de <a> « Offres » : ${URL_PUB}.`,
        evidence: [
          { kind: 'element', selector: '#offres', html: '<a href="#" id="offres">' },
          { kind: 'excerpt', label: 'URL de la fenêtre', value: URL_PUB },
        ],
      },
    ]);
  });

  it('élément sans nom : le sélecteur le remplace', () => {
    const [finding] = analyzeNewWindows(probe([atFocus({ ...offres, name: '' })])).findings;
    expect(finding?.message).toBe(
      `Une nouvelle fenêtre s'ouvre à la prise de focus de <a> « #offres » : ${URL_PUB}.`,
    );
  });

  it('about:blank cité tel quel', () => {
    const [finding] = analyzeNewWindows(probe([atLoad('about:blank')])).findings;
    expect(finding?.message).toBe(
      "Une nouvelle fenêtre s'ouvre sans action de l'utilisateur, au chargement de la page : about:blank.",
    );
  });

  it('dans l’ordre d’ouverture', () => {
    const result = analyzeNewWindows(probe([atFocus(), atLoad()]));
    expect(result.findings.map((f) => f.ruleId)).toEqual([
      'new-window-on-focus',
      'new-window-on-load',
    ]);
  });
});

describe('analyzeNewWindows : relevé arrêté à 10 fenêtres', () => {
  it('total cité dans chaque message, avant le point final', () => {
    const windows = Array.from({ length: 10 }, () => atLoad());
    const { findings } = analyzeNewWindows(probe(windows, 15));
    expect(findings).toHaveLength(10);
    for (const finding of findings) {
      expect(finding.message).toBe(
        `Une nouvelle fenêtre s'ouvre sans action de l'utilisateur, au chargement de la page : ${URL_PUB} (15 fenêtres ouvertes, 10 relevées).`,
      );
    }
  });

  it('total égal au relevé : pas de mention', () => {
    const [finding] = analyzeNewWindows(probe([atLoad()], 1)).findings;
    expect(finding?.message).not.toContain('relevées');
  });
});
