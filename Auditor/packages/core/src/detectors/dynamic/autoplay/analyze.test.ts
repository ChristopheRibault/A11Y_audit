import { describe, expect, it } from 'vitest';
import type { FocusTarget } from '../focus-tool.ts';
import { analyzeAutoplay } from './analyze.ts';
import type { AutoplayCandidate } from './probe.ts';

const SRC = 'http://127.0.0.1:4000/autoplay/assets/long.wav';

const son: FocusTarget = {
  uid: 2,
  selector: '#son',
  tag: 'audio',
  name: '',
  html: '<audio id="son" src="assets/long.wav" autoplay="">',
};

const candidate = (overrides: Partial<AutoplayCandidate> = {}): AutoplayCandidate => ({
  element: son,
  src: SRC,
  trigger: 'attribute',
  muted: false,
  volume: 1,
  loop: false,
  duration: 4,
  controls: false,
  ...overrides,
});

const analyze = (...candidates: AutoplayCandidate[]) => analyzeAutoplay({ candidates });

describe('analyzeAutoplay : constats', () => {
  it('aucun candidat : aucun constat, aucun avertissement', () => {
    expect(analyze()).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });

  it('attribut autoplay, 4 s : review 4.10.1, élément, durée et source en preuve', () => {
    expect(analyze(candidate()).findings).toEqual([
      {
        criterion: '4.10',
        test: '4.10.1',
        detector: 'autoplay',
        ruleId: 'autoplay-sound',
        level: 'review',
        message:
          "<audio> lance un son de 4 s sans action de l'utilisateur (attribut autoplay), sans contrôle natif pour l'arrêter.",
        evidence: [
          { kind: 'element', selector: '#son', html: son.html },
          { kind: 'measure', name: 'durée', value: 4, unit: 's', expected: '≤ 3' },
          { kind: 'excerpt', label: 'Source', value: SRC },
        ],
      },
    ]);
  });

  it('script, élément hors du DOM : review, nom du fichier cité, sans élément en preuve', () => {
    expect(analyze(candidate({ element: null, trigger: 'script' })).findings).toEqual([
      {
        criterion: '4.10',
        test: '4.10.1',
        detector: 'autoplay',
        ruleId: 'autoplay-sound-script',
        level: 'review',
        message:
          "Un son de 4 s est lancé par script au chargement (long.wav), sans contrôle natif pour l'arrêter.",
        evidence: [
          { kind: 'measure', name: 'durée', value: 4, unit: 's', expected: '≤ 3' },
          { kind: 'excerpt', label: 'Source', value: SRC },
        ],
      },
    ]);
  });

  it('script sur un élément du DOM : même message, élément en tête des preuves', () => {
    const [finding] = analyze(candidate({ trigger: 'script' })).findings;
    expect(finding?.ruleId).toBe('autoplay-sound-script');
    expect(finding?.evidence[0]).toEqual({ kind: 'element', selector: '#son', html: son.html });
  });

  it('durée décimale : virgule française', () => {
    const [finding] = analyze(candidate({ duration: 4.5 })).findings;
    expect(finding?.message).toContain('un son de 4,5 s ');
    expect(finding?.evidence[1]).toMatchObject({ kind: 'measure', value: 4.5 });
  });

  it('durée inconnue : « de durée inconnue », pas de mesure', () => {
    const [finding] = analyze(candidate({ duration: null })).findings;
    expect(finding?.message).toBe(
      "<audio> lance un son de durée inconnue sans action de l'utilisateur (attribut autoplay), sans contrôle natif pour l'arrêter.",
    );
    expect(finding?.evidence.map((e) => e.kind)).toEqual(['element', 'excerpt']);
  });

  it('direct (durée infinie) : « en continu », pas de mesure', () => {
    const [finding] = analyze(
      candidate({ duration: Number.POSITIVE_INFINITY, element: null, trigger: 'script' }),
    ).findings;
    expect(finding?.message).toBe(
      "Un son en continu est lancé par script au chargement (long.wav), sans contrôle natif pour l'arrêter.",
    );
    expect(finding?.evidence.map((e) => e.kind)).toEqual(['excerpt']);
  });

  it('boucle d’un son court : « en boucle », pas de mesure', () => {
    const [finding] = analyze(candidate({ duration: 2, loop: true })).findings;
    expect(finding?.message).toBe(
      "<audio> lance un son en boucle sans action de l'utilisateur (attribut autoplay), sans contrôle natif pour l'arrêter.",
    );
    expect(finding?.evidence.map((e) => e.kind)).toEqual(['element', 'excerpt']);
  });

  it('nom de fichier sans paramètres ni encodage', () => {
    const [finding] = analyze(
      candidate({
        element: null,
        trigger: 'script',
        src: 'http://127.0.0.1:4000/sons/annonce%20du%20jour.mp3?v=2#t=1',
      }),
    ).findings;
    expect(finding?.message).toContain('(annonce du jour.mp3)');
  });

  it('source inconnue : « source inconnue », pas d’extrait', () => {
    const [finding] = analyze(candidate({ element: null, trigger: 'script', src: '' })).findings;
    expect(finding?.message).toBe(
      "Un son de 4 s est lancé par script au chargement (source inconnue), sans contrôle natif pour l'arrêter.",
    );
    expect(finding?.evidence.map((e) => e.kind)).toEqual(['measure']);
  });
});

describe('analyzeAutoplay : sons écartés', () => {
  it.each([
    { name: 'muet', overrides: { muted: true } },
    { name: 'volume nul', overrides: { volume: 0 } },
    { name: 'exactement 3 s sans boucle', overrides: { duration: 3 } },
    { name: 'contrôles natifs', overrides: { controls: true } },
    { name: 'contrôles natifs, durée inconnue', overrides: { controls: true, duration: null } },
  ])('$name : aucun constat', ({ overrides }) => {
    expect(analyze(candidate(overrides)).findings).toEqual([]);
  });

  it('3,01 s : retenu', () => {
    expect(analyze(candidate({ duration: 3.01 })).findings).toHaveLength(1);
  });
});

describe('analyzeAutoplay : plafond', () => {
  it('12 sons : 10 constats, total cité avant le point final', () => {
    const { findings } = analyze(...Array.from({ length: 12 }, () => candidate()));
    expect(findings).toHaveLength(10);
    expect(findings[0]?.message).toBe(
      "<audio> lance un son de 4 s sans action de l'utilisateur (attribut autoplay), sans contrôle natif pour l'arrêter (12 sons concernés, 10 relevés).",
    );
  });

  it('sons écartés hors du total', () => {
    const { findings } = analyze(
      ...Array.from({ length: 10 }, () => candidate()),
      candidate({ muted: true }),
      candidate({ controls: true }),
    );
    expect(findings).toHaveLength(10);
    expect(findings[0]?.message).not.toContain('concernés');
  });
});
