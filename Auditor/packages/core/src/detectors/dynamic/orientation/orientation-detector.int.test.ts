import { describe, expect, it, onTestFinished } from 'vitest';
import { createMemoryArtifactStore } from '../../../artifacts/index.ts';
import type { Detector, DetectorResult } from '../../../model/index.ts';
import { auditPage } from '../../../orchestrate/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { fixtureUrl, newGuardedContext } from '../../../test-support/browser/open-fixture.ts';
import { createAxeDetector } from '../../static/axe/axe-detector.ts';
import { createOrientationDetector } from './orientation-detector.ts';

/** Constat réduit à : critère, niveau, règle, sélecteur de l'élément, début du message. */
const brief = (result: DetectorResult) =>
  result.findings.map((f) => {
    const element = f.evidence.find((e) => e.kind === 'element');
    return [f.criterion, f.level, f.ruleId, element?.selector, f.message.slice(0, 15)];
  });

async function run(name: string) {
  const artifacts = createMemoryArtifactStore();
  const { ctx } = await useDetectorContext(`orientation/${name}`, { artifacts });
  const result = await createOrientationDetector().run(ctx);
  return { result, artifacts };
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47];
const hidden = (mode: string) => ['13.9', 'review', 'orientation-content-hidden', undefined, mode];
const rotated = (selector: string, mode: string) => [
  '13.9',
  'review',
  'orientation-rotated',
  selector,
  mode,
];

describe('détecteur orientation : constats attendus et interdits par fixture', () => {
  it.each([
    { fixture: 'healthy.html', findings: [] },
    { fixture: 'lock-message.html', findings: [hidden('En mode portrai')] },
    { fixture: 'lock-landscape.html', findings: [hidden('En mode paysage')] },
    { fixture: 'script-lock.html', findings: [hidden('En mode portrai')] },
    { fixture: 'shadow.html', findings: [hidden('En mode portrai')] },
    { fixture: 'rotated.html', findings: [rotated('html', 'En mode portrai')] },
    { fixture: 'rotated-element.html', findings: [rotated('#app', 'En mode paysage')] },
  ])('$fixture', async ({ fixture, findings }) => {
    const { result } = await run(fixture);
    expect(brief(result)).toEqual(findings);
    expect(result.warnings).toEqual([]);
    expect(result.notApplicable).toEqual([]);
  });

  it('canvas.html : aucun texte, avertissement sans constat', async () => {
    const { result } = await run('canvas.html');
    expect(result.findings).toEqual([]);
    expect(result.warnings).toEqual([
      'Aucun texte visible dans les deux orientations : 13.9 non mesuré.',
    ]);
  });
});

describe('détecteur orientation : captures', () => {
  it('avec constats : paysage.png et portrait.png gardées, celle de l’orientation citée', async () => {
    const { result, artifacts } = await run('lock-message.html');
    expect(result.findings[0]?.evidence).toContainEqual({
      kind: 'screenshot',
      ref: 'portrait.png',
    });
    expect([...(await artifacts.get('paysage.png')).subarray(0, 4)]).toEqual(PNG_SIGNATURE);
    expect([...(await artifacts.get('portrait.png')).subarray(0, 4)]).toEqual(PNG_SIGNATURE);
  });

  it('sans constat : aucune capture', async () => {
    const { artifacts } = await run('healthy.html');
    await expect(artifacts.get('paysage.png')).rejects.toThrow();
    await expect(artifacts.get('portrait.png')).rejects.toThrow();
  });
});

describe('détecteur orientation dans l’orchestrateur, avec axe', () => {
  const referential = loadRgaaReferential('4.1.2');

  async function status(name: string, detectors: Detector[]) {
    const { context } = await newGuardedContext();
    onTestFinished(() => context.close());
    const result = await auditPage(context, fixtureUrl(`orientation/${name}`), {
      detectors,
      referential,
      collect: { settleMs: 0 },
    });
    if (!result.ok) throw new Error(`Audit impossible : ${result.error.message}`);
    return result.aggregation.verdicts.find((v) => v.criterion === '13.9')?.proposedStatus;
  }

  it('message « Tournez votre appareil » : non évalué avec axe seul, à vérifier avec orientation', async () => {
    expect(await status('lock-message.html', [createAxeDetector()])).toBe('non_evalue');
    expect(
      await status('lock-message.html', [createAxeDetector(), createOrientationDetector()]),
    ).toBe('a_verifier');
  });

  it('page adaptative : 13.9 aucun problème détecté', async () => {
    expect(await status('healthy.html', [createAxeDetector(), createOrientationDetector()])).toBe(
      'aucun_probleme_detecte',
    );
  });
});
