import { describe, expect, it, onTestFinished } from 'vitest';
import { createMemoryArtifactStore } from '../../../artifacts/index.ts';
import type { DetectorResult } from '../../../model/index.ts';
import { auditPage } from '../../../orchestrate/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { fixtureUrl, newGuardedContext } from '../../../test-support/browser/open-fixture.ts';
import { createFocusVisibleDetector } from './focus-visible-detector.ts';

/** Constat réduit à : critère, niveau, règle, sélecteur de l'élément. */
const brief = (result: DetectorResult) =>
  result.findings.map((f) => {
    const element = f.evidence.find((e) => e.kind === 'element');
    return [f.criterion, f.level, f.ruleId, element?.selector];
  });

async function run(name: string) {
  const artifacts = createMemoryArtifactStore();
  const { ctx } = await useDetectorContext(`focus-visible/${name}`, { artifacts });
  const result = await createFocusVisibleDetector().run(ctx);
  return { result, artifacts };
}

const notVisible = (selector: string) => ['10.7', 'review', 'focus-not-visible', selector];
const hidden = (selector: string) => ['10.7', 'review', 'focus-on-hidden-element', selector];
const covered = (selector: string) => ['10.7', 'review', 'focus-covered', selector];
const FRAMES = 'Contenu de 1 cadre(s) non examiné (focus visible).';

describe('détecteur focus-visible : constats attendus et interdits par fixture', () => {
  it.each([
    { fixture: 'healthy.html', findings: [], warnings: [] },
    { fixture: 'custom.html', findings: [], warnings: [] },
    { fixture: 'focus-visible-only.html', findings: [], warnings: [] },
    { fixture: 'image-map.html', findings: [], warnings: [] },
    { fixture: 'empty.html', findings: [], warnings: [] },
    {
      fixture: 'outline-none.html',
      findings: [notVisible('#l1'), notVisible('#l2'), notVisible('#b1'), notVisible('#c1')],
      warnings: [],
    },
    { fixture: 'mixed.html', findings: [notVisible('#l2')], warnings: [] },
    {
      fixture: 'hidden.html',
      findings: ['#evitement', '#hors-ecran', '#etroit', '#plat', '#haut', '#bas', '#droite'].map(
        hidden,
      ),
      warnings: [],
    },
    { fixture: 'focus-removed-twice.html', findings: [notVisible('#l4')], warnings: [] },
    { fixture: 'shadow.html', findings: [notVisible('#hote >> #interne')], warnings: [] },
    { fixture: 'frame.html', findings: [], warnings: [FRAMES] },
    // Spec 2.8.
    { fixture: 'enlarged-link.html', findings: [notVisible('#sans')], warnings: [] },
    {
      fixture: 'cookie-banner.html',
      findings: [notVisible('#refuser'), covered('#pied1'), covered('#pied2')],
      warnings: [],
    },
    { fixture: 'sticky-bar.html', findings: [covered('#premier')], warnings: [] },
    { fixture: 'floating-label.html', findings: [], warnings: [] },
    {
      fixture: 'frame-trap.html',
      findings: [],
      warnings: [FRAMES, "Le focus n'est pas ressorti d'un cadre : parcours interrompu."],
    },
  ])('$fixture', async ({ fixture, findings, warnings }) => {
    const { result } = await run(fixture);
    expect(brief(result)).toEqual(findings);
    expect(result.warnings).toEqual(warnings);
    expect(result.notApplicable).toEqual([]);
  });

  it('many.html : 14 éléments sans changement, 10 constats, total cité', async () => {
    const { result } = await run('many.html');
    expect(result.findings).toHaveLength(10);
    expect(result.findings[0]?.message).toContain('(14 éléments concernés, 10 relevés)');
  });
});

describe('détecteur focus-visible : captures', () => {
  it('éléments sans changement : focus-1.png… dans l’entrepôt, citées dans l’ordre des constats', async () => {
    const { result, artifacts } = await run('outline-none.html');
    expect(result.findings.map((f) => f.evidence.find((e) => e.kind === 'screenshot'))).toEqual(
      [1, 2, 3, 4].map((i) => ({ kind: 'screenshot', ref: `focus-${i}.png` })),
    );
    const png = await artifacts.get('focus-1.png');
    expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });

  it('constat après un élément visible : la capture suit le constat, pas la position dans le parcours', async () => {
    const { result, artifacts } = await run('mixed.html');
    expect(result.findings[0]?.evidence).toContainEqual({ kind: 'screenshot', ref: 'focus-1.png' });
    await expect(artifacts.get('focus-2.png')).rejects.toThrow();
  });

  it('captures numérotées dans l’ordre des constats, pas du parcours (spec 2.8 §5)', async () => {
    const { result, artifacts } = await run('cookie-banner.html');
    expect(
      result.findings.map((f) => [
        f.evidence[0]?.kind === 'element' ? f.evidence[0].selector : null,
        f.evidence.find((e) => e.kind === 'screenshot'),
      ]),
    ).toEqual([
      ['#refuser', { kind: 'screenshot', ref: 'focus-1.png' }],
      ['#pied1', { kind: 'screenshot', ref: 'focus-2.png' }],
      ['#pied2', { kind: 'screenshot', ref: 'focus-3.png' }],
    ]);
    expect((await artifacts.get('focus-3.png')).length).toBeGreaterThan(0);
  });

  it('élément recouvert : le bandeau cité en preuve', async () => {
    const { result } = await run('cookie-banner.html');
    const finding = result.findings.find((f) => f.ruleId === 'focus-covered');
    expect(finding?.evidence[1]).toMatchObject({ kind: 'element', selector: '#cookies' });
    expect(finding?.message).toContain('sous un élément fixé (<div> « Ce site utilise des cookies');
  });

  it('invisible au focus : pas de capture', async () => {
    const { result, artifacts } = await run('hidden.html');
    expect(result.findings.flatMap((f) => f.evidence).some((e) => e.kind === 'screenshot')).toBe(
      false,
    );
    await expect(artifacts.get('focus-1.png')).rejects.toThrow();
  });

  it('14 constats possibles : 10 captures', async () => {
    const { artifacts } = await run('many.html');
    expect((await artifacts.get('focus-10.png')).length).toBeGreaterThan(0);
    await expect(artifacts.get('focus-11.png')).rejects.toThrow();
  });

  it('page saine : aucune capture', async () => {
    const { artifacts } = await run('healthy.html');
    await expect(artifacts.get('focus-1.png')).rejects.toThrow();
  });
});

describe('détecteur focus-visible dans l’orchestrateur', () => {
  const referential = loadRgaaReferential('4.1.2');

  async function audit(name: string) {
    const { context } = await newGuardedContext();
    onTestFinished(() => context.close());
    const artifacts = createMemoryArtifactStore();
    const result = await auditPage(context, fixtureUrl(`focus-visible/${name}`), {
      detectors: [createFocusVisibleDetector()],
      referential,
      collect: { settleMs: 0 },
      artifacts,
    });
    if (!result.ok) throw new Error(`Audit impossible : ${result.error.message}`);
    const verdict = result.aggregation.verdicts.find((v) => v.criterion === '10.7');
    return { verdict, artifacts };
  }

  it('outline supprimé : 10.7 à vérifier, captures sous focus-visible/ dans l’entrepôt', async () => {
    const { verdict, artifacts } = await audit('outline-none.html');
    expect(verdict?.proposedStatus).toBe('a_verifier');
    expect(verdict?.findings[0]?.evidence).toContainEqual({
      kind: 'screenshot',
      ref: 'focus-visible/focus-1.png',
    });
    expect((await artifacts.get('focus-visible/focus-1.png')).length).toBeGreaterThan(0);
  });

  it('page saine : 10.7 aucun problème détecté', async () => {
    const { verdict } = await audit('healthy.html');
    expect(verdict?.proposedStatus).toBe('aucun_probleme_detecte');
  });
});
