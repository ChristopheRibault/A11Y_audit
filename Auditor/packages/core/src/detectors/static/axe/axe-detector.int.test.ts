import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import type { CriterionId, Finding, Level } from '../../../model/index.ts';
import { useFixture } from '../../../test-support/browser/open-fixture.ts';
import { createAxeDetector } from './axe-detector.ts';
import { AXE_RULE_CRITERIA } from './mapping.ts';
import { runAxe } from './run-axe.ts';

const require = createRequire(import.meta.url);
const fr = require('axe-core/locales/fr.json') as { rules: Record<string, { help: string }> };

// Créé à chaque usage : une erreur de création fait échouer le test, pas le chargement du fichier.
const detector = () => createAxeDetector();

async function audit(path: string) {
  const fixture = await useFixture(path);
  const result = await detector().run({ url: fixture.url, page: fixture.page });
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
      // Message en français : le `help` de la traduction officielle d'axe-core.
      expect(finding?.message).toBe(fr.rules[ruleId]?.help);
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
});

describe('détecteur axe : page saine', () => {
  it('aucun constat certain, aucune règle non rattachée', async () => {
    const { result } = await audit('axe/healthy.html');
    expect(result.findings.filter((finding) => finding.level === 'certain')).toEqual([]);
    expect(result.findings.filter((finding) => finding.criterion === '?')).toEqual([]);
    expect(result.warnings).toEqual([]);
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

  it('la version d’axe exécutée dans la page est celle du détecteur', async () => {
    const { page } = await useFixture('axe/healthy.html');
    const raw = await runAxe(page);
    expect(raw.testEngine).toEqual({ name: 'axe-core', version: detector().version });
  });

  it('ne modifie pas la page et ne laisse aucune page ouverte en plus', async () => {
    const { page } = await useFixture('axe/structure.html');
    const urlBefore = page.url();
    const domBefore = await page.content();
    await detector().run({ url: urlBefore, page });
    expect(page.url()).toBe(urlBefore);
    expect(await page.content()).toBe(domBefore);
    expect(page.context().pages()).toEqual([page]);
  });

  it('n’envoie aucune requête hors du serveur de fixtures', async () => {
    const { fixture } = await audit('axe/frames.html');
    expect(fixture.blockedRequests).toEqual([]);
  });

  it('page fermée : run est rejeté', async () => {
    const { page, url } = await useFixture('axe/healthy.html');
    await page.close();
    await expect(detector().run({ url, page })).rejects.toThrow();
  });
});
