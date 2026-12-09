import { describe, expect, it, onTestFinished } from 'vitest';
import type { Detector, DetectorResult } from '../../../model/index.ts';
import { auditPage } from '../../../orchestrate/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { fixtureUrl, newGuardedContext } from '../../../test-support/browser/open-fixture.ts';
import { createAxeDetector } from '../../static/axe/axe-detector.ts';
import { createNewWindowDetector } from './new-window-detector.ts';

/** Constat réduit à : critère, niveau, règle, sélecteur de l'élément. */
const brief = (result: DetectorResult) =>
  result.findings.map((f) => {
    const element = f.evidence.find((e) => e.kind === 'element');
    return [f.criterion, f.level, f.ruleId, element?.selector];
  });

describe('détecteur new-window : constats attendus et interdits par fixture', () => {
  it.each([
    { fixture: 'healthy.html', findings: [] },
    { fixture: 'on-load.html', findings: [['13.2', 'certain', 'new-window-on-load', undefined]] },
    // Observation par défaut (2 s) : la minuterie de 500 ms est comprise.
    { fixture: 'on-timer.html', findings: [['13.2', 'certain', 'new-window-on-load', undefined]] },
    { fixture: 'on-focus.html', findings: [['13.2', 'review', 'new-window-on-focus', '#offres']] },
  ])('$fixture', async ({ fixture, findings }) => {
    const { ctx } = await useDetectorContext(`new-window/${fixture}`);
    const result = await createNewWindowDetector().run(ctx);
    expect(brief(result)).toEqual(findings);
    expect(result.warnings).toEqual([]);
    expect(result.notApplicable).toEqual([]);
  });
});

describe('détecteur new-window dans l’orchestrateur, avec axe', () => {
  const referential = loadRgaaReferential('4.1.2');

  async function status(name: string, detectors: Detector[]) {
    const { context } = await newGuardedContext();
    onTestFinished(() => context.close());
    const result = await auditPage(context, fixtureUrl(`new-window/${name}`), {
      detectors,
      referential,
      collect: { settleMs: 0 },
    });
    if (!result.ok) throw new Error(`Audit impossible : ${result.error.message}`);
    return result.aggregation.verdicts.find((v) => v.criterion === '13.2')?.proposedStatus;
  }

  it('fenêtre au chargement : 13.2 non évalué avec axe seul, non conforme avec new-window', async () => {
    expect(await status('on-load.html', [createAxeDetector()])).toBe('non_evalue');
    expect(await status('on-load.html', [createAxeDetector(), createNewWindowDetector()])).toBe(
      'non_conforme',
    );
  });

  it('page saine : 13.2 aucun problème détecté', async () => {
    expect(await status('healthy.html', [createAxeDetector(), createNewWindowDetector()])).toBe(
      'aucun_probleme_detecte',
    );
  });
});
