import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { compareCriterionIds, loadRgaaReferential } from '../../../referential/index.ts';
import { createAxeDetector } from './axe-detector.ts';
import {
  AXE_EXPERIMENTAL_RULES,
  AXE_IGNORED_RULES,
  AXE_INCOMPLETE_AS_WARNING,
  AXE_RGAA_TAG_EXCEPTIONS,
  AXE_RULE_CRITERIA,
} from './mapping.ts';

const referential = loadRgaaReferential('4.1.2');
const installedRules = new Map(axe.getRules().map((rule) => [rule.ruleId, rule]));
const mappedRules = Object.entries(AXE_RULE_CRITERIA);
const mappedIds = new Set(Object.keys(AXE_RULE_CRITERIA));
const ignoredIds = new Set(Object.keys(AXE_IGNORED_RULES));
/** Règles qui ne produisent que des avertissements (ni rattachées, ni ignorées). */
const warningOnlyIds = new Set(
  Object.keys(AXE_INCOMPLETE_AS_WARNING).filter((id) => !mappedIds.has(id)),
);

/** Étiquette RGAA posée par Deque sur une règle (`RGAA-1.1.1` → `1.1.1`), s'il y en a une. */
function rgaaTag(tags: readonly string[]): string | undefined {
  return tags.find((tag) => /^RGAA-\d+\.\d+\.\d+$/.test(tag))?.slice('RGAA-'.length);
}

describe('exhaustivité : une décision pour chaque règle d’axe-core installé', () => {
  it('chaque règle installée est rattachée, ignorée ou traitée en avertissement', () => {
    const undecided = [...installedRules.keys()].filter(
      (id) => !mappedIds.has(id) && !ignoredIds.has(id) && !warningOnlyIds.has(id),
    );
    expect(undecided).toEqual([]);
  });

  it('aucune règle n’est à la fois rattachée et ignorée', () => {
    expect([...mappedIds].filter((id) => ignoredIds.has(id))).toEqual([]);
  });

  it('chaque règle citée existe dans axe-core installé', () => {
    const cited = [
      ...mappedIds,
      ...ignoredIds,
      ...AXE_EXPERIMENTAL_RULES,
      ...Object.keys(AXE_INCOMPLETE_AS_WARNING),
      ...Object.keys(AXE_RGAA_TAG_EXCEPTIONS),
    ];
    expect(cited.filter((id) => !installedRules.has(id))).toEqual([]);
  });

  it('décomptes : 92 rattachées, 12 ignorées, 1 en avertissement seul (105 au total)', () => {
    expect(mappedIds.size).toBe(92);
    expect(ignoredIds.size).toBe(12);
    expect([...warningOnlyIds]).toEqual(['frame-tested']);
    expect(installedRules.size).toBe(105);
  });
});

describe('AXE_IGNORED_RULES', () => {
  it('les 12 règles écartées', () => {
    expect([...ignoredIds].sort()).toEqual(
      [
        'aria-roledescription',
        'audio-caption',
        'duplicate-id',
        'duplicate-id-active',
        'landmark-complementary-is-top-level',
        'color-contrast-enhanced',
        'identical-links-same-purpose',
        'meta-refresh-no-exceptions',
        'target-size',
        'hidden-content',
        'accesskeys',
        'label-title-only',
      ].sort(),
    );
  });

  it.each(Object.entries(AXE_IGNORED_RULES))('%s : raison écrite', (_, reason) => {
    expect(reason.trim()).not.toBe('');
  });

  it('toute règle dépréciée est ignorée', () => {
    const deprecated = [...installedRules.values()]
      .filter((rule) => rule.tags.includes('deprecated'))
      .map((rule) => rule.ruleId);
    expect(deprecated.length).toBeGreaterThan(0);
    expect(deprecated.filter((id) => !ignoredIds.has(id))).toEqual([]);
  });
});

describe('AXE_EXPERIMENTAL_RULES', () => {
  it('les 5 règles expérimentales étiquetées RGAA, activées explicitement', () => {
    expect([...AXE_EXPERIMENTAL_RULES].sort()).toEqual(
      [
        'css-orientation-lock',
        'focus-order-semantics',
        'p-as-heading',
        'table-fake-caption',
        'td-has-header',
      ].sort(),
    );
  });

  it.each([...AXE_EXPERIMENTAL_RULES])('%s : expérimentale dans axe, et rattachée', (ruleId) => {
    expect(installedRules.get(ruleId)?.tags).toContain('experimental');
    expect(mappedIds.has(ruleId)).toBe(true);
  });
});

describe('AXE_INCOMPLETE_AS_WARNING', () => {
  it('frame-tested (cadre non analysé) et css-orientation-lock (styles illisibles)', () => {
    expect(Object.keys(AXE_INCOMPLETE_AS_WARNING).sort()).toEqual([
      'css-orientation-lock',
      'frame-tested',
    ]);
  });

  it.each(Object.entries(AXE_INCOMPLETE_AS_WARNING))('%s : message écrit', (_, message) => {
    expect(message.trim()).not.toBe('');
  });
});

describe('AXE_RULE_CRITERIA : contenu', () => {
  it('aria-hidden-focus relève du 10.8 et html-xml-lang-mismatch du 8.3, comme l’indique axe', () => {
    expect(AXE_RULE_CRITERIA['aria-hidden-focus']).toEqual([{ criterion: '10.8', test: '10.8.1' }]);
    expect(AXE_RULE_CRITERIA['html-xml-lang-mismatch']).toEqual([
      { criterion: '8.3', test: '8.3.1' },
    ]);
  });

  it('règles sans étiquette RGAA rattachées par analyse', () => {
    expect(AXE_RULE_CRITERIA['heading-order']).toEqual([{ criterion: '9.1' }]);
    expect(AXE_RULE_CRITERIA['tabindex']).toEqual([{ criterion: '12.8' }]);
    expect(AXE_RULE_CRITERIA['empty-table-header']).toEqual([{ criterion: '5.6' }]);
    expect(AXE_RULE_CRITERIA['scope-attr-valid']).toEqual([{ criterion: '5.7' }]);
    expect(AXE_RULE_CRITERIA['meta-viewport-large']).toEqual([{ criterion: '10.4' }]);
    expect(AXE_RULE_CRITERIA['avoid-inline-spacing']).toEqual([
      { criterion: '10.12', test: '10.12.1' },
    ]);
    for (const ruleId of ['aria-braille-equivalent', 'aria-tooltip-name', 'summary-name']) {
      expect(AXE_RULE_CRITERIA[ruleId], ruleId).toEqual([{ criterion: '7.1' }]);
    }
    for (const ruleId of [
      'aria-allowed-role',
      'aria-dialog-name',
      'aria-text',
      'aria-treeitem-name',
    ]) {
      expect(AXE_RULE_CRITERIA[ruleId], ruleId).toEqual([{ criterion: '7.1' }]);
    }
  });

  it('les règles landmark-* et region relèvent du 9.2 seul', () => {
    const landmarkRules = mappedRules.filter(
      ([id]) => id.startsWith('landmark-') || id === 'region',
    );
    expect(landmarkRules).toHaveLength(9);
    for (const [ruleId, targets] of landmarkRules) {
      expect(
        targets.map((t) => t.criterion),
        ruleId,
      ).toEqual(['9.2']);
    }
  });

  it('cibles indicatives : 1.2, 1.3, 6.1, 11.2 et 13.9, chacune par une seule règle', () => {
    const indicative = mappedRules.flatMap(([ruleId, targets]) =>
      targets.filter((t) => t.indicative === true).map((t) => `${t.criterion} ${ruleId}`),
    );
    expect(indicative.sort()).toEqual(
      [
        '1.2 presentation-role-conflict',
        '1.3 image-redundant-alt',
        '6.1 label-content-name-mismatch',
        '11.2 form-field-multiple-labels',
        '13.9 css-orientation-lock',
      ].sort(),
    );
  });

  it('un critère indicatif ne reçoit que des cibles indicatives', () => {
    const indicativeCriteria = new Set(
      mappedRules.flatMap(([, targets]) =>
        targets.filter((t) => t.indicative === true).map((t) => t.criterion),
      ),
    );
    const mixed = mappedRules.flatMap(([ruleId, targets]) =>
      targets
        .filter((t) => indicativeCriteria.has(t.criterion) && t.indicative !== true)
        .map((t) => `${t.criterion} ${ruleId}`),
    );
    expect(mixed).toEqual([]);
  });

  it('aucune règle n’a de liste de critères vide ni de critère en double', () => {
    for (const [ruleId, targets] of mappedRules) {
      expect(targets.length, ruleId).toBeGreaterThan(0);
      const criteria = targets.map((target) => target.criterion);
      expect(new Set(criteria).size, ruleId).toBe(criteria.length);
    }
  });
});

describe('AXE_RULE_CRITERIA : cohérence avec axe-core installé', () => {
  it.each(mappedRules.map(([ruleId]) => ruleId))(
    '%s est exécutée : active par défaut ou expérimentale activée ; non dépréciée',
    (ruleId) => {
      const rule = installedRules.get(ruleId);
      expect(rule, `règle absente d'axe-core ${axe.version}`).toBeDefined();
      expect(rule?.enabled === true || AXE_EXPERIMENTAL_RULES.includes(ruleId)).toBe(true);
      expect(rule?.tags).not.toContain('deprecated');
    },
  );

  it('chaque étiquette RGAA d’axe est reprise, sauf exception déclarée', () => {
    const disagreements: string[] = [];
    for (const [ruleId, targets] of mappedRules) {
      const tag = rgaaTag(installedRules.get(ruleId)?.tags ?? []);
      if (tag === undefined || ruleId in AXE_RGAA_TAG_EXCEPTIONS) continue;
      const criterion = tag.split('.').slice(0, 2).join('.');
      if (!targets.some((target) => target.criterion === criterion && target.test === tag)) {
        disagreements.push(`${ruleId} : axe indique ${tag}`);
      }
    }
    expect(disagreements).toEqual([]);
  });

  it('toutes les règles étiquetées RGAA par axe sont rattachées', () => {
    const tagged = [...installedRules.values()].filter((r) => rgaaTag(r.tags) !== undefined);
    expect(tagged).toHaveLength(67);
    expect(tagged.map((r) => r.ruleId).filter((id) => !mappedIds.has(id))).toEqual([]);
  });

  it('chaque exception déclarée vise une règle rattachée, avec une raison', () => {
    for (const [ruleId, reason] of Object.entries(AXE_RGAA_TAG_EXCEPTIONS)) {
      expect(AXE_RULE_CRITERIA, ruleId).toHaveProperty(ruleId);
      expect(reason.trim(), ruleId).not.toBe('');
    }
  });
});

describe('AXE_RULE_CRITERIA : cohérence avec le référentiel RGAA 4.1.2', () => {
  it.each(mappedRules)(
    '%s : critères et tests existent, chaque test appartient à son critère',
    (_, targets) => {
      for (const { criterion, test } of targets) {
        expect(referential.has(criterion), criterion).toBe(true);
        if (test !== undefined) {
          expect(referential.get(criterion).tests.map((t) => t.id)).toContain(test);
        }
      }
    },
  );
});

describe('createAxeDetector', () => {
  // Créé à chaque test : une erreur de création fait échouer le test, pas le chargement du fichier.
  const detector = () => createAxeDetector();

  it('identité : id axe, statique, version d’axe-core installée', () => {
    expect(detector()).toMatchObject({ id: 'axe', kind: 'static', version: '4.14.1' });
    expect(detector().version).toBe(axe.version);
  });

  it('couverture : critères des cibles non indicatives, triés, sans doublon ni « ? »', () => {
    const expected = [
      ...new Set(
        mappedRules.flatMap(([, targets]) =>
          targets.filter((t) => t.indicative !== true).map((t) => t.criterion),
        ),
      ),
    ].sort(compareCriterionIds);
    expect(detector().criteria).toEqual(expected);
    expect(detector().criteria).toEqual([
      '1.1',
      '2.1',
      '2.2',
      '3.2',
      '4.3',
      '4.10',
      '5.2',
      '5.4',
      '5.6',
      '5.7',
      '6.2',
      '7.1',
      '7.3',
      '8.2',
      '8.3',
      '8.4',
      '8.5',
      '8.8',
      '9.1',
      '9.2',
      '9.3',
      '10.4',
      '10.6',
      '10.8',
      '10.12',
      '11.1',
      '11.9',
      '11.13',
      '12.7',
      '12.8',
      '13.1',
      '13.8',
    ]);
  });

  it('les critères indicatifs ne sont pas couverts', () => {
    for (const criterion of ['1.2', '1.3', '6.1', '11.2', '13.9']) {
      expect(detector().criteria, criterion).not.toContain(criterion);
    }
  });

  it('une table injectée change la couverture', () => {
    const custom = createAxeDetector({
      mapping: { region: [{ criterion: '12.6' }, { criterion: '9.2' }] },
    });
    expect(custom.criteria).toEqual(['9.2', '12.6']);
  });

  it('une cible « ? » dans une table injectée n’entre pas dans la couverture', () => {
    const custom = createAxeDetector({
      mapping: { region: [{ criterion: '9.2' }], tabindex: [{ criterion: '?' }] },
    });
    expect(custom.criteria).toEqual(['9.2']);
  });

  it('une cible indicative dans une table injectée n’entre pas dans la couverture', () => {
    const custom = createAxeDetector({
      mapping: {
        region: [{ criterion: '9.2' }],
        'image-redundant-alt': [{ criterion: '1.3', indicative: true }],
      },
    });
    expect(custom.criteria).toEqual(['9.2']);
  });
});
