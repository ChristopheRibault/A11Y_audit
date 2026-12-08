import axe from 'axe-core';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { CriterionId, Finding, Level } from '../../../model/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { useFixture } from '../../../test-support/browser/open-fixture.ts';
import { createAxeDetector } from './axe-detector.ts';
import { AXE_IGNORED_RULES, AXE_RULE_CRITERIA } from './mapping.ts';
import { runAxe } from './run-axe.ts';

const require = createRequire(import.meta.url);
const fr = require('axe-core/locales/fr.json') as { rules: Record<string, { help: string }> };
/** `help` anglais d'axe : repris quand la traduction française manque (6 règles en 4.14.1). */
const enHelp = new Map(axe.getRules().map((rule) => [rule.ruleId, rule.help]));

function expectedHelp(ruleId: string): string | undefined {
  return fr.rules[ruleId]?.help ?? enHelp.get(ruleId);
}

const all = (ruleIds: string[], criterion: CriterionId, level: Level): Expected[] =>
  ruleIds.map((ruleId) => ({ ruleId, criterion, level }));

// Créé à chaque usage : une erreur de création fait échouer le test, pas le chargement du fichier.
const detector = () => createAxeDetector();

// Étape 1.7 : le contexte du détecteur porte l'instantané ; la fixture est donc collectée.
async function audit(path: string) {
  const fixture = await useDetectorContext(path);
  const result = await detector().run(fixture.ctx);
  return { fixture, result };
}

interface Expected {
  ruleId: string;
  criterion: CriterionId;
  level: Level;
}

/** Règles attendues par fixture, avec le niveau observé sur axe-core 4.14.1. */
const cases: { fixture: string; expected: Expected[] }[] = [
  {
    fixture: 'axe/images.html',
    expected: [
      'image-alt',
      'input-image-alt',
      'role-img-alt',
      'svg-img-alt',
      'area-alt',
      'object-alt',
    ].map((ruleId) => ({ ruleId, criterion: '1.1', level: 'certain' })),
  },
  {
    fixture: 'axe/frames.html',
    expected: [{ ruleId: 'frame-title', criterion: '2.1', level: 'certain' }],
  },
  {
    fixture: 'axe/contrast.html',
    expected: [{ ruleId: 'color-contrast', criterion: '3.2', level: 'certain' }],
  },
  // axe ne peut pas savoir si une vidéo sans piste a besoin de sous-titres : il demande une vérification.
  {
    fixture: 'axe/media.html',
    expected: [{ ruleId: 'video-caption', criterion: '4.3', level: 'review' }],
  },
  {
    fixture: 'axe/links-buttons.html',
    expected: [
      { ruleId: 'link-name', criterion: '6.2', level: 'certain' },
      { ruleId: 'button-name', criterion: '11.9', level: 'certain' },
      { ruleId: 'input-button-name', criterion: '11.9', level: 'certain' },
    ],
  },
  {
    fixture: 'axe/aria.html',
    expected: [
      ...[
        'aria-valid-attr',
        'aria-valid-attr-value',
        'aria-required-attr',
        'aria-allowed-attr',
        'aria-roles',
      ].map((ruleId): Expected => ({ ruleId, criterion: '7.1', level: 'certain' })),
      { ruleId: 'aria-hidden-focus', criterion: '10.8', level: 'certain' },
      // axe ne sait pas si l'id en double gêne réellement la restitution : il demande une vérification.
      { ruleId: 'duplicate-id-aria', criterion: '8.2', level: 'review' },
    ],
  },
  {
    fixture: 'axe/lang.html',
    expected: [
      { ruleId: 'html-lang-valid', criterion: '8.4', level: 'certain' },
      { ruleId: 'valid-lang', criterion: '8.8', level: 'certain' },
    ],
  },
  {
    fixture: 'axe/lang-mismatch.html',
    expected: [{ ruleId: 'html-xml-lang-mismatch', criterion: '8.3', level: 'certain' }],
  },
  {
    fixture: 'collector/no-lang.html',
    expected: [{ ruleId: 'html-has-lang', criterion: '8.3', level: 'certain' }],
  },
  {
    fixture: 'collector/no-title.html',
    expected: [{ ruleId: 'document-title', criterion: '8.5', level: 'certain' }],
  },
  {
    fixture: 'axe/structure.html',
    expected: [
      { ruleId: 'heading-order', criterion: '9.1', level: 'review' },
      { ruleId: 'empty-heading', criterion: '9.1', level: 'review' },
      { ruleId: 'page-has-heading-one', criterion: '9.1', level: 'review' },
      { ruleId: 'landmark-one-main', criterion: '9.2', level: 'review' },
      { ruleId: 'region', criterion: '9.2', level: 'review' },
      { ruleId: 'skip-link', criterion: '12.7', level: 'review' },
      { ruleId: 'tabindex', criterion: '12.8', level: 'review' },
    ],
  },
  // Sans titre, zone ni lien d'évitement, axe ne conclut pas : il demande une vérification.
  {
    fixture: 'axe/bypass.html',
    expected: [{ ruleId: 'bypass', criterion: '12.7', level: 'review' }],
  },
  {
    fixture: 'axe/forms.html',
    expected: [
      { ruleId: 'label', criterion: '11.1', level: 'certain' },
      { ruleId: 'select-name', criterion: '11.1', level: 'certain' },
      { ruleId: 'autocomplete-valid', criterion: '11.13', level: 'certain' },
    ],
  },
  // Étape 1.6 : règles ajoutées à la table. Niveaux observés sur axe-core 4.14.1 ;
  // « review » vient soit d'un incomplete d'axe, soit d'une règle best-practice ou expérimentale.
  {
    fixture: 'axe/aria-names.html',
    expected: [
      { ruleId: 'aria-command-name', criterion: '11.9', level: 'certain' },
      ...all(
        ['aria-input-field-name', 'aria-meter-name', 'aria-progressbar-name'],
        '11.1',
        'certain',
      ),
      ...all(
        ['aria-toggle-field-name', 'aria-tooltip-name', 'aria-tab-name', 'summary-name'],
        '7.1',
        'certain',
      ),
      ...all(['aria-treeitem-name', 'aria-dialog-name'], '7.1', 'review'),
    ],
  },
  {
    fixture: 'axe/aria-usage.html',
    expected: [
      ...all(
        ['aria-conditional-attr', 'aria-deprecated-role', 'nested-interactive'],
        '7.1',
        'certain',
      ),
      ...all(['aria-required-children', 'aria-required-parent'], '9.3', 'certain'),
      ...all(
        ['aria-prohibited-attr', 'aria-braille-equivalent', 'aria-allowed-role', 'aria-text'],
        '7.1',
        'review',
      ),
      { ruleId: 'presentation-role-conflict', criterion: '1.2', level: 'review' },
    ],
  },
  {
    fixture: 'axe/aria-hidden-body.html',
    expected: [{ ruleId: 'aria-hidden-body', criterion: '10.8', level: 'certain' }],
  },
  {
    fixture: 'axe/lists.html',
    expected: all(['list', 'listitem', 'definition-list', 'dlitem'], '9.3', 'certain'),
  },
  {
    fixture: 'axe/tables.html',
    expected: [
      { ruleId: 'td-headers-attr', criterion: '5.7', level: 'certain' },
      { ruleId: 'table-duplicate-name', criterion: '5.2', level: 'review' },
      { ruleId: 'empty-table-header', criterion: '5.6', level: 'review' },
      { ruleId: 'table-fake-caption', criterion: '5.4', level: 'review' },
      ...all(['th-has-data-cells', 'scope-attr-valid', 'td-has-header'], '5.7', 'review'),
    ],
  },
  {
    fixture: 'axe/landmarks.html',
    expected: all(
      [
        'landmark-banner-is-top-level',
        'landmark-contentinfo-is-top-level',
        'landmark-main-is-top-level',
        'landmark-no-duplicate-banner',
        'landmark-no-duplicate-contentinfo',
        'landmark-no-duplicate-main',
        'landmark-unique',
      ],
      '9.2',
      'review',
    ),
  },
  {
    fixture: 'axe/frames-more.html',
    expected: [
      { ruleId: 'frame-title-unique', criterion: '2.2', level: 'review' },
      { ruleId: 'frame-focusable-content', criterion: '7.3', level: 'certain' },
    ],
  },
  {
    fixture: 'axe/motion.html',
    expected: all(['blink', 'marquee'], '13.8', 'certain'),
  },
  {
    fixture: 'axe/meta-refresh.html',
    expected: [{ ruleId: 'meta-refresh', criterion: '13.1', level: 'certain' }],
  },
  {
    fixture: 'axe/meta-viewport.html',
    expected: [{ ruleId: 'meta-viewport', criterion: '10.4', level: 'certain' }],
  },
  {
    fixture: 'axe/meta-viewport-large.html',
    expected: [{ ruleId: 'meta-viewport-large', criterion: '10.4', level: 'review' }],
  },
  // Son de 4 s sans contrôle : axe ne conclut jamais sur cette règle, il demande une vérification.
  {
    fixture: 'axe/media-autoplay.html',
    expected: [{ ruleId: 'no-autoplay-audio', criterion: '4.10', level: 'review' }],
  },
  {
    fixture: 'axe/text-and-forms.html',
    expected: [
      { ruleId: 'link-in-text-block', criterion: '10.6', level: 'certain' },
      { ruleId: 'avoid-inline-spacing', criterion: '10.12', level: 'certain' },
      { ruleId: 'label-content-name-mismatch', criterion: '6.1', level: 'certain' },
      { ruleId: 'scrollable-region-focusable', criterion: '7.3', level: 'certain' },
      { ruleId: 'p-as-heading', criterion: '9.1', level: 'review' },
      { ruleId: 'form-field-multiple-labels', criterion: '11.2', level: 'review' },
      { ruleId: 'image-redundant-alt', criterion: '1.3', level: 'review' },
      { ruleId: 'server-side-image-map', criterion: '1.1', level: 'review' },
      { ruleId: 'focus-order-semantics', criterion: '12.8', level: 'review' },
    ],
  },
  {
    fixture: 'axe/orientation.html',
    expected: [{ ruleId: 'css-orientation-lock', criterion: '13.9', level: 'review' }],
  },
];

function findingFor(findings: readonly Finding[], ruleId: string): Finding | undefined {
  return findings.find((finding) => finding.ruleId === ruleId);
}

describe('détecteur axe : règles rattachées, une fixture par famille', () => {
  it('les cas couvrent toutes les règles de la table', () => {
    const covered = cases.flatMap(({ expected }) => expected.map((e) => e.ruleId));
    expect(new Set(covered)).toEqual(new Set(Object.keys(AXE_RULE_CRITERIA)));
  });

  it.each(cases)('$fixture', async ({ fixture, expected }) => {
    const { result } = await audit(fixture);
    for (const { ruleId, criterion, level } of expected) {
      const finding = findingFor(result.findings, ruleId);
      expect(finding, `aucun constat ${ruleId}`).toBeDefined();
      expect(finding).toMatchObject({ detector: 'axe', criterion, level });
      // Message : le `help` de la traduction française officielle d'axe-core, l'anglais à défaut.
      expect(finding?.message).toBe(expectedHelp(ruleId));
    }
  });

  it('une violation dans une iframe est localisée par « cadre >> élément »', async () => {
    const { result } = await audit('axe/frames.html');
    const finding = findingFor(result.findings, 'image-alt');
    expect(finding?.evidence).toEqual([
      expect.objectContaining({
        kind: 'element',
        selector: '#cadre-sans-titre >> #img-dans-cadre',
      }),
    ]);
  });

  // Parcourt toutes les fixtures : délai élargi.
  it('aucune fixture ne produit de constat non rattaché', async () => {
    const unmapped: string[] = [];
    for (const { fixture } of cases) {
      const { result } = await audit(fixture);
      for (const finding of result.findings.filter((f) => f.criterion === '?')) {
        unmapped.push(`${fixture} : ${finding.ruleId}`);
      }
    }
    expect(unmapped).toEqual([]);
  }, 120_000);

  it('label-title-only est ignorée : aucun constat sur un champ étiqueté par title seul', async () => {
    const { result } = await audit('axe/text-and-forms.html');
    expect(result.findings.filter((f) => f.ruleId === 'label-title-only')).toEqual([]);
  });
});

describe('détecteur axe : page saine', () => {
  it('aucun constat certain, aucune règle non rattachée', async () => {
    const { result } = await audit('axe/healthy.html');
    expect(result.findings.filter((finding) => finding.level === 'certain')).toEqual([]);
    expect(result.findings.filter((finding) => finding.criterion === '?')).toEqual([]);
    expect(result.warnings).toEqual([]);
  });

  it('page sans feuille de style : avertissement sur l’orientation, pas de constat 13.9', async () => {
    const { result } = await audit('axe/images.html');
    expect(result.findings.filter((f) => f.ruleId === 'css-orientation-lock')).toEqual([]);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toMatch(/orientation/i);
  });
});

describe('détecteur axe : exécution', () => {
  it('chaque règle de la table est réellement exécutée par axe', async () => {
    const { page } = await useFixture('axe/healthy.html');
    const raw = await runAxe(page);
    const executed = new Set(
      [raw.violations, raw.incomplete, raw.passes, raw.inapplicable].flat().map((rule) => rule.id),
    );
    const notExecuted = Object.keys(AXE_RULE_CRITERIA).filter((ruleId) => !executed.has(ruleId));
    expect(notExecuted).toEqual([]);
  });

  it('les règles ignorées ne sont pas exécutées', async () => {
    const { page } = await useFixture('axe/healthy.html');
    const raw = await runAxe(page);
    const executed = new Set(
      [raw.violations, raw.incomplete, raw.passes, raw.inapplicable].flat().map((rule) => rule.id),
    );
    expect(Object.keys(AXE_IGNORED_RULES).filter((ruleId) => executed.has(ruleId))).toEqual([]);
  });

  it('la version d’axe exécutée dans la page est celle du détecteur', async () => {
    const { page } = await useFixture('axe/healthy.html');
    const raw = await runAxe(page);
    expect(raw.testEngine).toEqual({ name: 'axe-core', version: detector().version });
  });

  it('ne modifie pas la page et ne laisse aucune page ouverte en plus', async () => {
    const { page, ctx } = await useDetectorContext('axe/structure.html');
    const urlBefore = page.url();
    const domBefore = await page.content();
    await detector().run(ctx);
    expect(page.url()).toBe(urlBefore);
    expect(await page.content()).toBe(domBefore);
    expect(page.context().pages()).toEqual([page]);
  });

  it('n’envoie aucune requête hors du serveur de fixtures', async () => {
    const { fixture } = await audit('axe/frames.html');
    expect(fixture.blockedRequests).toEqual([]);
  });

  it('page fermée : run est rejeté', async () => {
    const { page, ctx } = await useDetectorContext('axe/healthy.html');
    await page.close();
    await expect(detector().run(ctx)).rejects.toThrow();
  });
});
