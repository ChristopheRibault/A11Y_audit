import { describe, expect, it, onTestFinished } from 'vitest';
import type { Detector, DetectorResult } from '../../../model/index.ts';
import { auditPage } from '../../../orchestrate/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { fixtureUrl, newGuardedContext } from '../../../test-support/browser/open-fixture.ts';
import { createAxeDetector } from '../../static/axe/axe-detector.ts';
import { createAutoplayDetector } from './autoplay-detector.ts';

/** Constat réduit à : critère, niveau, règle, sélecteur de l'élément. */
const brief = (result: DetectorResult) =>
  result.findings.map((f) => {
    const element = f.evidence.find((e) => e.kind === 'element');
    return [f.criterion, f.level, f.ruleId, element?.selector];
  });

const sound = (selector: string) => ['4.10', 'review', 'autoplay-sound', selector];
const scripted = (selector?: string) => ['4.10', 'review', 'autoplay-sound-script', selector];

describe('détecteur autoplay : constats attendus et interdits par fixture', () => {
  it.each([
    { fixture: 'healthy.html', findings: [] },
    { fixture: 'attribute.html', findings: [sound('#son')] },
    { fixture: 'short.html', findings: [] },
    { fixture: 'short-loop.html', findings: [sound('#son')] },
    { fixture: 'muted.html', findings: [] },
    { fixture: 'controls.html', findings: [] },
    { fixture: 'hidden-controls.html', findings: [sound('#son')] },
    { fixture: 'script.html', findings: [scripted(), scripted('#jingle')] },
    { fixture: 'shadow.html', findings: [sound('#hote >> #son')] },
  ])('$fixture', async ({ fixture, findings }) => {
    const { ctx } = await useDetectorContext(`autoplay/${fixture}`);
    const result = await createAutoplayDetector().run(ctx);
    expect(brief(result)).toEqual(findings);
    expect(result.warnings).toEqual([]);
    expect(result.notApplicable).toEqual([]);
  });
});

describe('détecteur autoplay dans l’orchestrateur, avec axe', () => {
  const referential = loadRgaaReferential('4.1.2');

  async function status(name: string, detectors: Detector[]) {
    const { context } = await newGuardedContext();
    onTestFinished(() => context.close());
    const result = await auditPage(context, fixtureUrl(`autoplay/${name}`), {
      detectors,
      referential,
      collect: { settleMs: 0 },
    });
    if (!result.ok) throw new Error(`Audit impossible : ${result.error.message}`);
    return result.aggregation.verdicts.find((v) => v.criterion === '4.10')?.proposedStatus;
  }

  it('son lancé par script : axe seul ne voit rien, autoplay le signale', async () => {
    expect(await status('script.html', [createAxeDetector()])).toBe('aucun_probleme_detecte');
    expect(await status('script.html', [createAxeDetector(), createAutoplayDetector()])).toBe(
      'a_verifier',
    );
  });

  it('page saine : 4.10 aucun problème détecté', async () => {
    expect(await status('healthy.html', [createAxeDetector(), createAutoplayDetector()])).toBe(
      'aucun_probleme_detecte',
    );
  });
});
