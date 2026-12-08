import { describe, expect, it, onTestFinished } from 'vitest';
import { createMemoryArtifactStore } from '../../../artifacts/index.ts';
import type { Detector, DetectorResult } from '../../../model/index.ts';
import { auditPage } from '../../../orchestrate/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { fixtureUrl, newGuardedContext } from '../../../test-support/browser/open-fixture.ts';
import { createReflowDetector } from './reflow-detector.ts';

/** Constat réduit à : critère, niveau, règle, sélecteur du premier élément. */
const brief = (result: DetectorResult) =>
  result.findings.map((f) => {
    const element = f.evidence.find((e) => e.kind === 'element');
    return [f.criterion, f.level, f.ruleId, element?.selector];
  });

async function run(name: string) {
  const artifacts = createMemoryArtifactStore();
  const { ctx } = await useDetectorContext(`reflow/${name}`, { artifacts });
  const result = await createReflowDetector().run(ctx);
  return { result, artifacts };
}

const VERTICAL_WARNING =
  "Page en écriture verticale : le défilement à 256 px de haut (test 10.11.2) n'est pas vérifié.";

describe('détecteur reflow : constats attendus et interdits par fixture', () => {
  it.each([
    { fixture: 'healthy.html', findings: [] },
    { fixture: 'media-query.html', findings: [] },
    { fixture: 'scroll-container.html', findings: [] },
    { fixture: 'offscreen-left.html', findings: [] },
    { fixture: 'fixed.html', findings: [] },
    { fixture: 'one-pixel.html', findings: [] },
    {
      fixture: 'fixed-width.html',
      findings: [['10.11', 'certain', 'reflow-horizontal-scroll', '#cadre']],
    },
    {
      fixture: 'long-word.html',
      findings: [['10.11', 'certain', 'reflow-horizontal-scroll', '#adresse']],
    },
    {
      fixture: 'transform.html',
      findings: [['10.11', 'certain', 'reflow-horizontal-scroll', '#decale']],
    },
    {
      fixture: 'data-table.html',
      findings: [['10.11', 'review', 'reflow-exception', '#horaires']],
    },
    {
      fixture: 'wide-image.html',
      findings: [['10.11', 'review', 'reflow-exception', '#panorama']],
    },
    { fixture: 'code.html', findings: [['10.11', 'review', 'reflow-exception', '#exemple']] },
    { fixture: 'table-cell.html', findings: [['10.11', 'review', 'reflow-exception', '#cellule']] },
    {
      fixture: 'mixed.html',
      findings: [
        ['10.11', 'certain', 'reflow-horizontal-scroll', '#cadre'],
        ['10.11', 'review', 'reflow-exception', '#horaires'],
      ],
    },
    { fixture: 'clipped-html.html', findings: [['10.11', 'review', 'reflow-clipped', '#cadre']] },
    { fixture: 'chart.html', findings: [['10.11', 'review', 'reflow-exception', '#graphique']] },
    { fixture: 'clipped.html', findings: [['10.11', 'review', 'reflow-clipped', '#cadre']] },
    {
      fixture: 'invisible.html',
      findings: [['10.11', 'certain', 'reflow-horizontal-scroll', undefined]],
    },
    {
      fixture: 'shadow.html',
      findings: [['10.11', 'certain', 'reflow-horizontal-scroll', '#hote >> #interne']],
    },
  ])('$fixture', async ({ fixture, findings }) => {
    const { result } = await run(fixture);
    expect(brief(result)).toEqual(findings);
    expect(result.warnings).toEqual([]);
    expect(result.notApplicable).toEqual([]);
  });

  it('vertical.html : aucun constat, avertissement 10.11.2', async () => {
    const { result } = await run('vertical.html');
    expect(result).toEqual({ findings: [], notApplicable: [], warnings: [VERTICAL_WARNING] });
  });
});

describe('détecteur reflow : capture', () => {
  it('débordement : capture PNG pleine page à 320 px (reflow-320.png), citée en preuve', async () => {
    const { result, artifacts } = await run('fixed-width.html');
    expect(result.findings[0]?.evidence).toContainEqual({
      kind: 'screenshot',
      ref: 'reflow-320.png',
    });
    const png = await artifacts.get('reflow-320.png');
    expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    // Largeur PNG (octets 16 à 19) : toute la largeur du contenu (960 px), pas la seule fenêtre.
    expect(Buffer.from(png).readUInt32BE(16)).toBe(960);
  });

  it('page saine : aucune capture', async () => {
    const { artifacts } = await run('healthy.html');
    await expect(artifacts.get('reflow-320.png')).rejects.toThrow();
  });
});

describe('détecteur reflow dans l’orchestrateur', () => {
  const referential = loadRgaaReferential('4.1.2');

  async function audit(name: string, detectors: Detector[]) {
    const { context } = await newGuardedContext();
    onTestFinished(() => context.close());
    const artifacts = createMemoryArtifactStore();
    const result = await auditPage(context, fixtureUrl(`reflow/${name}`), {
      detectors,
      referential,
      collect: { settleMs: 0 },
      artifacts,
    });
    if (!result.ok) throw new Error(`Audit impossible : ${result.error.message}`);
    const verdict = result.aggregation.verdicts.find((v) => v.criterion === '10.11');
    return { result, artifacts, verdict };
  }

  it('conteneur trop large : 10.11 non conforme, capture sous reflow/ dans l’entrepôt', async () => {
    const { verdict, artifacts } = await audit('fixed-width.html', [createReflowDetector()]);
    expect(verdict?.proposedStatus).toBe('non_conforme');
    expect(verdict?.findings[0]?.evidence).toContainEqual({
      kind: 'screenshot',
      ref: 'reflow/reflow-320.png',
    });
    expect((await artifacts.get('reflow/reflow-320.png')).length).toBeGreaterThan(0);
  });

  it('page saine : 10.11 aucun problème détecté', async () => {
    const { verdict } = await audit('healthy.html', [createReflowDetector()]);
    expect(verdict?.proposedStatus).toBe('aucun_probleme_detecte');
  });

  it('tableau large : 10.11 à vérifier', async () => {
    const { verdict } = await audit('data-table.html', [createReflowDetector()]);
    expect(verdict?.proposedStatus).toBe('a_verifier');
  });

  it('le détecteur dynamique suivant reçoit une page neuve de 1280 px', async () => {
    let seen: unknown;
    const spy: Detector = {
      id: 'spy',
      version: '0.0.0',
      kind: 'dynamic',
      criteria: [],
      run: ({ page }) => {
        seen = page.viewportSize();
        return Promise.resolve({ findings: [], notApplicable: [], warnings: [] });
      },
    };
    await audit('fixed-width.html', [createReflowDetector(), spy]);
    expect(seen).toEqual({ width: 1280, height: 800 });
  });
});
