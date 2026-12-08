import { describe, expect, it, onTestFinished } from 'vitest';
import { createMemoryArtifactStore } from '../../../artifacts/index.ts';
import type { DetectorResult } from '../../../model/index.ts';
import { auditPage } from '../../../orchestrate/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { fixtureUrl, newGuardedContext } from '../../../test-support/browser/open-fixture.ts';
import { createKeyboardDetector } from './keyboard-detector.ts';

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const MODAL_WARNING =
  'Boîte de dialogue modale ouverte au chargement : seul son contenu est parcouru.';
const INCOMPLETE =
  'Parcours clavier interrompu (piège ou boucle) : éléments non atteints non recherchés (7.3).';

async function run(name: string) {
  const artifacts = createMemoryArtifactStore();
  const { ctx } = await useDetectorContext(`keyboard/${name}`, { artifacts });
  const result = await createKeyboardDetector().run(ctx);
  return { result, artifacts };
}

/** Constat réduit à : critère, niveau, règle, sélecteur de l'élément. */
const brief = (result: DetectorResult) =>
  result.findings.map((f) => {
    const element = f.evidence.find((e) => e.kind === 'element');
    return [f.criterion, f.level, f.ruleId, element?.selector];
  });

describe('détecteur keyboard : constats attendus et interdits par fixture', () => {
  it.each([
    { fixture: 'healthy.html', findings: [], warnings: [] },
    {
      fixture: 'trap.html',
      findings: [['12.9', 'certain', 'keyboard-trap', '#widget']],
      warnings: [INCOMPLETE],
    },
    {
      fixture: 'trap-shift-exit.html',
      findings: [['12.9', 'review', 'keyboard-trap', '#widget']],
      warnings: [INCOMPLETE],
    },
    {
      fixture: 'trap-escape-exit.html',
      findings: [['12.9', 'review', 'keyboard-trap', '#editeur']],
      warnings: [INCOMPLETE],
    },
    {
      fixture: 'loop.html',
      findings: [['12.9', 'review', 'focus-loop', '#accepter']],
      warnings: [INCOMPLETE],
    },
    // Modales légitimes : ni piège, ni éléments « non atteints » derrière la boîte.
    { fixture: 'modal-native.html', findings: [], warnings: [MODAL_WARNING] },
    { fixture: 'modal-aria.html', findings: [], warnings: [MODAL_WARNING] },
    {
      fixture: 'unreached.html',
      findings: [['7.3', 'review', 'focus-not-reached', '#saute']],
      warnings: [],
    },
    {
      fixture: 'focus-removed.html',
      findings: [['7.3', 'review', 'focus-removed', '#fuyant']],
      warnings: [],
    },
    { fixture: 'autofocus.html', findings: [], warnings: [] },
    {
      fixture: 'frame.html',
      findings: [],
      warnings: ["1 cadre(s) : leur contenu n'est pas parcouru au clavier."],
    },
    { fixture: 'empty.html', findings: [], warnings: [] },
    {
      fixture: 'tab-blocked.html',
      findings: [
        ['7.3', 'review', 'focus-not-reached', '#premier'],
        ['7.3', 'review', 'focus-not-reached', '#second'],
      ],
      warnings: [
        "Tab n'atteint aucun élément alors que 2 sont attendus : la page n'est pas parcourable au clavier.",
      ],
    },
    { fixture: 'inventory.html', findings: [], warnings: [] },
  ])('$fixture', async ({ fixture, findings, warnings }) => {
    const { result } = await run(fixture);
    expect(brief(result)).toEqual(findings);
    expect(result.warnings).toEqual(warnings);
    expect(result.notApplicable).toEqual([]);
  });
});

describe('détecteur keyboard : captures', () => {
  it('piège : capture PNG enregistrée (piege.png) et citée en preuve', async () => {
    const { result, artifacts } = await run('trap.html');
    expect(result.findings[0]?.evidence).toContainEqual({ kind: 'screenshot', ref: 'piege.png' });
    const png = await artifacts.get('piege.png');
    expect(Array.from(png.slice(0, 8))).toEqual(PNG_SIGNATURE);
    // Fenêtre seule (1280 × 800), pas la page entière (plus haute) : en-tête IHDR.
    const view = new DataView(png.buffer, png.byteOffset);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([1280, 800]);
  });

  it('boucle : capture boucle.png citée en preuve', async () => {
    const { result, artifacts } = await run('loop.html');
    expect(result.findings[0]?.evidence).toContainEqual({ kind: 'screenshot', ref: 'boucle.png' });
    expect((await artifacts.get('boucle.png')).length).toBeGreaterThan(0);
  });

  it('page saine : aucune capture', async () => {
    const { artifacts } = await run('healthy.html');
    await expect(artifacts.get('piege.png')).rejects.toThrow();
    await expect(artifacts.get('boucle.png')).rejects.toThrow();
  });
});

describe('détecteur keyboard dans l’orchestrateur', () => {
  const referential = loadRgaaReferential('4.1.2');

  async function audit(name: string) {
    const { context } = await newGuardedContext();
    onTestFinished(() => context.close());
    const artifacts = createMemoryArtifactStore();
    const result = await auditPage(context, fixtureUrl(`keyboard/${name}`), {
      detectors: [createKeyboardDetector()],
      referential,
      collect: { settleMs: 0 },
      artifacts,
    });
    if (!result.ok) throw new Error(`Audit impossible : ${result.error.message}`);
    const verdict = (criterion: string) =>
      result.aggregation.verdicts.find((v) => v.criterion === criterion);
    return { result, artifacts, verdict };
  }

  it('piège : 12.9 non conforme, capture sous keyboard/ dans l’entrepôt fourni', async () => {
    const { verdict, artifacts } = await audit('trap.html');
    expect(verdict('12.9')?.proposedStatus).toBe('non_conforme');
    expect(verdict('12.9')?.findings[0]?.evidence).toContainEqual({
      kind: 'screenshot',
      ref: 'keyboard/piege.png',
    });
    expect((await artifacts.get('keyboard/piege.png')).length).toBeGreaterThan(0);
  });

  it('page saine : 12.9 aucun problème détecté ; 7.3 non évalué (non couvert)', async () => {
    const { verdict } = await audit('healthy.html');
    expect(verdict('12.9')?.proposedStatus).toBe('aucun_probleme_detecte');
    expect(verdict('7.3')?.proposedStatus).toBe('non_evalue');
  });

  it('élément sauté : 7.3 à vérifier', async () => {
    const { verdict } = await audit('unreached.html');
    expect(verdict('7.3')?.proposedStatus).toBe('a_verifier');
  });
});
