import { describe, expect, it } from 'vitest';
import type { FocusTarget } from '../focus-tool.ts';
import { analyzeOrientation } from './analyze.ts';
import {
  ORIENTATION_LANDSCAPE,
  ORIENTATION_PORTRAIT,
  type OrientationMeasure,
  type OrientationProbe,
  type RotatedElement,
} from './probe.ts';

const html: FocusTarget = {
  uid: 0,
  selector: 'html',
  tag: 'html',
  name: '',
  html: '<html lang="fr">',
};
const app: FocusTarget = {
  uid: 4,
  selector: '#app',
  tag: 'div',
  name: 'Application pivotée',
  html: '<div id="app">',
};

const landscape = (
  textLength = 250,
  textExcerpt = 'Contenu',
  rotated: RotatedElement[] = [],
): OrientationMeasure => ({
  viewport: { ...ORIENTATION_LANDSCAPE },
  textLength,
  textExcerpt,
  rotated,
});
const portrait = (
  textLength = 250,
  textExcerpt = 'Contenu',
  rotated: RotatedElement[] = [],
): OrientationMeasure => ({
  viewport: { ...ORIENTATION_PORTRAIT },
  textLength,
  textExcerpt,
  rotated,
});

const probe = (l: OrientationMeasure, p: OrientationMeasure): OrientationProbe => ({
  landscape: l,
  portrait: p,
});

describe('analyzeOrientation : texte masqué selon l’orientation', () => {
  it('même texte dans les deux orientations : aucun constat, aucun avertissement', () => {
    expect(analyzeOrientation(probe(landscape(), portrait(240)))).toEqual({
      findings: [],
      notApplicable: [],
      warnings: [],
    });
  });

  it('portrait réduit à 4 % : review 13.9.1, mesure, texte affiché et capture en preuve', () => {
    const result = analyzeOrientation(
      probe(landscape(250), portrait(10, 'Tournez votre appareil')),
      {
        screenshotRefs: {
          landscape: 'orientation/paysage.png',
          portrait: 'orientation/portrait.png',
        },
      },
    );
    expect(result.findings).toEqual([
      {
        criterion: '13.9',
        test: '13.9.1',
        detector: 'orientation',
        ruleId: 'orientation-content-hidden',
        level: 'review',
        message:
          "En mode portrait (390 × 844), le texte visible est réduit à 4 % de celui du mode paysage : contenu masqué selon l'orientation. Texte affiché : « Tournez votre appareil ».",
        evidence: [
          { kind: 'measure', name: 'texte visible', value: 4, unit: '%', expected: '≥ 50' },
          { kind: 'excerpt', label: 'Texte affiché', value: 'Tournez votre appareil' },
          { kind: 'screenshot', ref: 'orientation/portrait.png' },
        ],
      },
    ]);
  });

  it('paysage réduit : constat sur le paysage, comparé au portrait', () => {
    const [finding] = analyzeOrientation(
      probe(landscape(30, 'Tournez votre appareil en mode portrait'), portrait(300)),
    ).findings;
    expect(finding?.message).toBe(
      "En mode paysage (844 × 390), le texte visible est réduit à 10 % de celui du mode portrait : contenu masqué selon l'orientation. Texte affiché : « Tournez votre appareil en mode portrait ».",
    );
  });

  it('sans capture fournie : pas de preuve de capture', () => {
    const [finding] = analyzeOrientation(probe(landscape(250), portrait(10, 'Tournez'))).findings;
    expect(finding?.evidence.map((e) => e.kind)).toEqual(['measure', 'excerpt']);
  });

  it('exactement 50 % : seuil atteint, aucun constat', () => {
    expect(analyzeOrientation(probe(landscape(500), portrait(250))).findings).toEqual([]);
  });

  it('49,8 % : sous le seuil, pourcentage arrondi vers le bas (49 %)', () => {
    const [finding] = analyzeOrientation(probe(landscape(500), portrait(249))).findings;
    expect(finding?.ruleId).toBe('orientation-content-hidden');
    expect(finding?.evidence[0]).toMatchObject({ kind: 'measure', value: 49 });
    expect(finding?.message).toContain('réduit à 49 %');
  });

  it('aucun texte affiché dans l’orientation réduite : 0 %, ni extrait ni citation', () => {
    const [finding] = analyzeOrientation(probe(landscape(250), portrait(0, ''))).findings;
    expect(finding?.message).toBe(
      "En mode portrait (390 × 844), le texte visible est réduit à 0 % de celui du mode paysage : contenu masqué selon l'orientation.",
    );
    expect(finding?.evidence.map((e) => e.kind)).toEqual(['measure']);
  });

  it('aucun texte dans les deux orientations : avertissement, aucun constat', () => {
    expect(analyzeOrientation(probe(landscape(0, ''), portrait(0, '')))).toEqual({
      findings: [],
      notApplicable: [],
      warnings: ['Aucun texte visible dans les deux orientations : 13.9 non mesuré.'],
    });
  });
});

describe('analyzeOrientation : contenu pivoté', () => {
  it('html pivoté de 90° en portrait : review 13.9.1, élément et capture en preuve', () => {
    const result = analyzeOrientation(
      probe(landscape(), portrait(250, 'Contenu', [{ element: html, angle: 90 }])),
      { screenshotRefs: { portrait: 'orientation/portrait.png' } },
    );
    expect(result.findings).toEqual([
      {
        criterion: '13.9',
        test: '13.9.1',
        detector: 'orientation',
        ruleId: 'orientation-rotated',
        level: 'review',
        message:
          'En mode portrait (390 × 844), <html> est pivoté de 90° : contenu affiché de travers.',
        evidence: [
          { kind: 'element', selector: 'html', html: '<html lang="fr">' },
          { kind: 'screenshot', ref: 'orientation/portrait.png' },
        ],
      },
    ]);
  });

  it('autre élément : balise et sélecteur cités', () => {
    const [finding] = analyzeOrientation(
      probe(landscape(250, 'Contenu', [{ element: app, angle: 270 }]), portrait()),
    ).findings;
    expect(finding?.message).toBe(
      'En mode paysage (844 × 390), <div> (#app) est pivoté de 270° : contenu affiché de travers.',
    );
  });

  it('pivoté sans aucun texte : constat quand même, avec l’avertissement', () => {
    const result = analyzeOrientation(
      probe(landscape(0, ''), portrait(0, '', [{ element: html, angle: 90 }])),
    );
    expect(result.findings.map((f) => f.ruleId)).toEqual(['orientation-rotated']);
    expect(result.warnings).toEqual([
      'Aucun texte visible dans les deux orientations : 13.9 non mesuré.',
    ]);
  });
});

describe('analyzeOrientation : ordre des constats', () => {
  it('paysage puis portrait ; dans chaque orientation, texte masqué puis éléments pivotés', () => {
    const result = analyzeOrientation(
      probe(
        landscape(20, 'Tournez', [{ element: app, angle: 270 }]),
        portrait(250, 'Contenu', [
          { element: html, angle: 90 },
          { element: app, angle: 90 },
        ]),
      ),
    );
    expect(result.findings.map((f) => [f.ruleId, f.message.slice(0, 15)])).toEqual([
      ['orientation-content-hidden', 'En mode paysage'],
      ['orientation-rotated', 'En mode paysage'],
      ['orientation-rotated', 'En mode portrai'],
      ['orientation-rotated', 'En mode portrai'],
    ]);
  });
});
