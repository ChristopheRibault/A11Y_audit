import { describe, expect, it, onTestFinished } from 'vitest';
import type { Detector, DetectorResult } from '../../../model/index.ts';
import { auditPage } from '../../../orchestrate/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { fixtureUrl, newGuardedContext } from '../../../test-support/browser/open-fixture.ts';
import { createAxeDetector } from '../../static/axe/axe-detector.ts';
import { createSkipLinkDetector } from './skip-link-detector.ts';

/** Constat réduit à : critère, niveau, règle, sélecteur du premier élément. */
const brief = (result: DetectorResult) =>
  result.findings.map((f) => {
    const element = f.evidence.find((e) => e.kind === 'element');
    return [f.criterion, f.level, f.ruleId, element?.selector];
  });

describe('détecteur skip-link : constats attendus et interdits par fixture', () => {
  it.each([
    { fixture: 'healthy.html', findings: [] },
    { fixture: 'visible.html', findings: [] },
    { fixture: 'quick-access.html', findings: [] },
    { fixture: 'named-anchor.html', findings: [] },
    { fixture: 'absolute-href.html', findings: [] },
    { fixture: 'empty.html', findings: [] },
    { fixture: 'short.html', findings: [] },
    { fixture: 'thin.html', findings: [['12.7', 'review', 'skip-link-hidden', '#evitement']] },
    {
      fixture: 'transparent.html',
      findings: [['12.7', 'review', 'skip-link-hidden', '#evitement']],
    },
    { fixture: 'encoded.html', findings: [] },
    { fixture: 'wrapper.html', findings: [] },
    { fixture: 'no-main.html', findings: [] },
    { fixture: 'hash-only.html', findings: [['12.7', 'review', 'skip-link-missing', '#haut']] },
    { fixture: 'offscreen.html', findings: [['12.7', 'review', 'skip-link-hidden', '#evitement']] },
    { fixture: 'missing.html', findings: [['12.7', 'review', 'skip-link-missing', '#n1']] },
    { fixture: 'late.html', findings: [['12.7', 'review', 'skip-link-missing', '#n1']] },
    {
      fixture: 'target-missing.html',
      findings: [['12.7', 'certain', 'skip-link-target-missing', '#evitement']],
    },
    {
      fixture: 'broken.html',
      findings: [['12.7', 'certain', 'skip-link-not-functional', '#evitement']],
    },
    { fixture: 'sr-only.html', findings: [['12.7', 'review', 'skip-link-hidden', '#evitement']] },
    {
      fixture: 'not-main.html',
      findings: [['12.7', 'review', 'skip-link-target-not-main', '#evitement']],
    },
  ])('$fixture', async ({ fixture, findings }) => {
    const { ctx } = await useDetectorContext(`skip-link/${fixture}`);
    const result = await createSkipLinkDetector().run(ctx);
    expect(brief(result)).toEqual(findings);
    expect(result.warnings).toEqual([]);
    expect(result.notApplicable).toEqual([]);
  });
});

describe('détecteur skip-link dans l’orchestrateur, avec axe', () => {
  const referential = loadRgaaReferential('4.1.2');

  async function status12_7(name: string, detectors: Detector[]) {
    const { context } = await newGuardedContext();
    onTestFinished(() => context.close());
    const result = await auditPage(context, fixtureUrl(`skip-link/${name}`), {
      detectors,
      referential,
      collect: { settleMs: 0 },
    });
    if (!result.ok) throw new Error(`Audit impossible : ${result.error.message}`);
    return result.aggregation.verdicts.find((v) => v.criterion === '12.7')?.proposedStatus;
  }

  it('page sans lien d’évitement mais avec main : axe seul se trompe, skip-link corrige', async () => {
    // bypass passe dès qu'une zone main existe : le RGAA exige un lien.
    expect(await status12_7('missing.html', [createAxeDetector()])).toBe('aucun_probleme_detecte');
    expect(await status12_7('missing.html', [createAxeDetector(), createSkipLinkDetector()])).toBe(
      'a_verifier',
    );
  });

  it('lien d’évitement sain : aucun problème détecté', async () => {
    expect(await status12_7('healthy.html', [createAxeDetector(), createSkipLinkDetector()])).toBe(
      'aucun_probleme_detecte',
    );
  });

  it('lien neutralisé : non conforme', async () => {
    expect(await status12_7('broken.html', [createAxeDetector(), createSkipLinkDetector()])).toBe(
      'non_conforme',
    );
  });
});
