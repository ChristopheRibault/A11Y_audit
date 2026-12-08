import { describe, expect, it, onTestFinished } from 'vitest';
import { createMemoryArtifactStore } from '../../../artifacts/index.ts';
import type { Detector, DetectorResult } from '../../../model/index.ts';
import { auditPage } from '../../../orchestrate/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { fixtureUrl, newGuardedContext } from '../../../test-support/browser/open-fixture.ts';
import { createAxeDetector } from '../../static/axe/axe-detector.ts';
import { createTextSpacingDetector, createTextZoomDetector } from './text-fit-detectors.ts';

/** Constat réduit à : critère, niveau, règle, sélecteur de l'élément. */
const brief = (result: DetectorResult) =>
  result.findings.map((f) => {
    const element = f.evidence.find((e) => e.kind === 'element');
    return [f.criterion, f.level, f.ruleId, element?.selector];
  });

async function run(detector: Detector, name: string) {
  const artifacts = createMemoryArtifactStore();
  const { ctx } = await useDetectorContext(`text-fit/${name}`, { artifacts });
  const result = await detector.run(ctx);
  return { result, artifacts };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];

describe('détecteur text-spacing : constats attendus et interdits par fixture', () => {
  const spacing = (rule: string, selector: string) => ['10.12', 'review', rule, selector];

  it.each([
    { fixture: 'healthy.html', findings: [] },
    { fixture: 'scroll-box.html', findings: [] },
    { fixture: 'already-clipped.html', findings: [] },
    { fixture: 'sr-only.html', findings: [] },
    { fixture: 'collapsed.html', findings: [] },
    { fixture: 'zoom-clip.html', findings: [] },
    { fixture: 'fixed-height-clip.html', findings: [spacing('text-spacing-clipped', '#boite')] },
    {
      fixture: 'fixed-height-overflow.html',
      findings: [spacing('text-spacing-overflow', '#boite')],
    },
    { fixture: 'button-ellipsis.html', findings: [spacing('text-spacing-clipped', '#envoyer')] },
    { fixture: 'important.html', findings: [spacing('text-spacing-clipped', '#boite')] },
    { fixture: 'csp.html', findings: [spacing('text-spacing-clipped', '#boite')] },
    {
      fixture: 'shadow.html',
      findings: [spacing('text-spacing-clipped', '#hote >> #boite')],
    },
    {
      fixture: 'nested.html',
      findings: [
        spacing('text-spacing-clipped', '#carte'),
        spacing('text-spacing-overflow', '#resume'),
        spacing('text-spacing-overflow', '#interne'),
      ],
    },
  ])('$fixture', async ({ fixture, findings }) => {
    const { result } = await run(createTextSpacingDetector(), fixture);
    expect(brief(result)).toEqual(findings);
    expect(result.warnings).toEqual([]);
    expect(result.notApplicable).toEqual([]);
  });

  it('many.html : 10 constats, total cité', async () => {
    const { result } = await run(createTextSpacingDetector(), 'many.html');
    expect(result.findings).toHaveLength(10);
    expect(result.findings[0]?.message).toContain('(14 éléments concernés, 10 relevés)');
  });
});

describe('détecteur text-zoom : constats attendus et interdits par fixture', () => {
  const zoom = (rule: string, selector: string) => ['10.4', 'review', rule, selector];

  it.each([
    { fixture: 'healthy.html', findings: [] },
    { fixture: 'fixed-height-clip.html', findings: [] },
    { fixture: 'button-ellipsis.html', findings: [] },
    { fixture: 'zoom-clip.html', findings: [zoom('text-zoom-clipped', '#menu')] },
    { fixture: 'zoom-overflow.html', findings: [zoom('text-zoom-overflow', '#menu')] },
  ])('$fixture', async ({ fixture, findings }) => {
    const { result } = await run(createTextZoomDetector(), fixture);
    expect(brief(result)).toEqual(findings);
    expect(result.warnings).toEqual([]);
    expect(result.notApplicable).toEqual([]);
  });
});

describe('détecteurs text-zoom et text-spacing : captures', () => {
  it('espacement avec constats : espacement.png pleine page, citée en preuve', async () => {
    const { result, artifacts } = await run(createTextSpacingDetector(), 'fixed-height-clip.html');
    expect(result.findings[0]?.evidence).toContainEqual({
      kind: 'screenshot',
      ref: 'espacement.png',
    });
    expect([...(await artifacts.get('espacement.png')).subarray(0, 4)]).toEqual(PNG_SIGNATURE);
  });

  it('capture de la page entière, pas de la seule fenêtre', async () => {
    const { artifacts } = await run(createTextSpacingDetector(), 'long-text.html');
    const png = Buffer.from(await artifacts.get('espacement.png'));
    // Hauteur PNG (octets 20 à 23) : plus que la fenêtre de 800 px (page de plus de 1 500 px).
    expect(png.readUInt32BE(20)).toBeGreaterThan(1500);
  });

  it('zoom avec constats : zoom-200.png à 640 px de large, citée en preuve', async () => {
    const { result, artifacts } = await run(createTextZoomDetector(), 'zoom-clip.html');
    expect(result.findings[0]?.evidence).toContainEqual({
      kind: 'screenshot',
      ref: 'zoom-200.png',
    });
    const png = Buffer.from(await artifacts.get('zoom-200.png'));
    // Largeur PNG (octets 16 à 19) : la fenêtre de 640 px, au moins (page entière).
    expect(png.readUInt32BE(16)).toBeGreaterThanOrEqual(640);
    expect(png.readUInt32BE(16)).toBeLessThan(1280);
  });

  it('sans constat : aucune capture', async () => {
    const zoomRun = await run(createTextZoomDetector(), 'healthy.html');
    await expect(zoomRun.artifacts.get('zoom-200.png')).rejects.toThrow();
    const spacingRun = await run(createTextSpacingDetector(), 'healthy.html');
    await expect(spacingRun.artifacts.get('espacement.png')).rejects.toThrow();
  });
});

describe('détecteurs text-zoom et text-spacing dans l’orchestrateur, avec axe', () => {
  const referential = loadRgaaReferential('4.1.2');

  async function statuses(name: string, detectors: Detector[]) {
    const { context } = await newGuardedContext();
    onTestFinished(() => context.close());
    const result = await auditPage(context, fixtureUrl(`text-fit/${name}`), {
      detectors,
      referential,
      collect: { settleMs: 0 },
    });
    if (!result.ok) throw new Error(`Audit impossible : ${result.error.message}`);
    const status = (criterion: string) =>
      result.aggregation.verdicts.find((v) => v.criterion === criterion)?.proposedStatus;
    return { '10.4': status('10.4'), '10.12': status('10.12') };
  }

  it('texte coupé par les espacements : axe seul se trompe, text-spacing corrige', async () => {
    expect((await statuses('fixed-height-clip.html', [createAxeDetector()]))['10.12']).toBe(
      'aucun_probleme_detecte',
    );
    expect(
      await statuses('fixed-height-clip.html', [
        createAxeDetector(),
        createTextZoomDetector(),
        createTextSpacingDetector(),
      ]),
    ).toEqual({ '10.4': 'aucun_probleme_detecte', '10.12': 'a_verifier' });
  });

  it('navigation coupée à 200 % : 10.4 à vérifier', async () => {
    expect(
      await statuses('zoom-clip.html', [
        createAxeDetector(),
        createTextZoomDetector(),
        createTextSpacingDetector(),
      ]),
    ).toEqual({ '10.4': 'a_verifier', '10.12': 'aucun_probleme_detecte' });
  });

  it('page saine : 10.4 et 10.12 aucun problème détecté', async () => {
    expect(
      await statuses('healthy.html', [
        createAxeDetector(),
        createTextZoomDetector(),
        createTextSpacingDetector(),
      ]),
    ).toEqual({ '10.4': 'aucun_probleme_detecte', '10.12': 'aucun_probleme_detecte' });
  });
});
