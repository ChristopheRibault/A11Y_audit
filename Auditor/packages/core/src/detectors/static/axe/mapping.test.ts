import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { compareCriterionIds, loadRgaaReferential } from '../../../referential/index.ts';
import { createAxeDetector } from './axe-detector.ts';
import { AXE_RGAA_TAG_EXCEPTIONS, AXE_RULE_CRITERIA } from './mapping.ts';

const referential = loadRgaaReferential('4.1.2');
const installedRules = new Map(axe.getRules().map((rule) => [rule.ruleId, rule]));
const mappedRules = Object.entries(AXE_RULE_CRITERIA);

/** Étiquette RGAA posée par Deque sur une règle (`RGAA-1.1.1` → `1.1.1`), s'il y en a une. */
function rgaaTag(tags: readonly string[]): string | undefined {
  return tags.find((tag) => /^RGAA-\d+\.\d+\.\d+$/.test(tag))?.slice('RGAA-'.length);
}

describe('AXE_RULE_CRITERIA : contenu de l’étape 1.3', () => {
  it('rattache les 35 règles retenues', () => {
    expect(Object.keys(AXE_RULE_CRITERIA).sort()).toEqual(
      [
        'image-alt',
        'input-image-alt',
        'role-img-alt',
        'svg-img-alt',
        'area-alt',
        'object-alt',
        'frame-title',
        'color-contrast',
        'video-caption',
        'link-name',
        'aria-valid-attr',
        'aria-valid-attr-value',
        'aria-required-attr',
        'aria-allowed-attr',
        'aria-roles',
        'aria-hidden-focus',
        'duplicate-id-aria',
        'html-has-lang',
        'html-lang-valid',
        'html-xml-lang-mismatch',
        'document-title',
        'valid-lang',
        'heading-order',
        'empty-heading',
        'page-has-heading-one',
        'landmark-one-main',
        'region',
        'label',
        'select-name',
        'button-name',
        'input-button-name',
        'autocomplete-valid',
        'bypass',
        'tabindex',
        'skip-link',
      ].sort(),
    );
  });

  it('aria-hidden-focus relève du 10.8 et html-xml-lang-mismatch du 8.3, comme l’indique axe', () => {
    expect(AXE_RULE_CRITERIA['aria-hidden-focus']).toEqual([{ criterion: '10.8', test: '10.8.1' }]);
    expect(AXE_RULE_CRITERIA['html-xml-lang-mismatch']).toEqual([
      { criterion: '8.3', test: '8.3.1' },
    ]);
  });

  it('les règles best-practice sans étiquette RGAA sont rattachées sans test', () => {
    expect(AXE_RULE_CRITERIA['heading-order']).toEqual([{ criterion: '9.1' }]);
    expect(AXE_RULE_CRITERIA['empty-heading']).toEqual([{ criterion: '9.1' }]);
    expect(AXE_RULE_CRITERIA['page-has-heading-one']).toEqual([{ criterion: '9.1' }]);
    expect(AXE_RULE_CRITERIA['landmark-one-main']).toEqual([{ criterion: '9.2' }]);
    expect(AXE_RULE_CRITERIA['tabindex']).toEqual([{ criterion: '12.8' }]);
  });

  it('region n’est rattachée qu’au 9.2', () => {
    expect(AXE_RULE_CRITERIA['region']).toEqual([{ criterion: '9.2', test: '9.2.1' }]);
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
    '%s existe, est active par défaut, ni dépréciée ni expérimentale',
    (ruleId) => {
      const rule = installedRules.get(ruleId);
      expect(rule, `règle absente d'axe-core ${axe.version}`).toBeDefined();
      expect(rule?.enabled).toBe(true);
      expect(rule?.tags).not.toContain('deprecated');
      expect(rule?.tags).not.toContain('experimental');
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

  it('couverture : les critères de la table, triés, sans doublon ni « ? »', () => {
    const expected = [
      ...new Set(mappedRules.flatMap(([, targets]) => targets.map((t) => t.criterion))),
    ].sort(compareCriterionIds);
    expect(detector().criteria).toEqual(expected);
    expect(detector().criteria).toEqual([
      '1.1',
      '2.1',
      '3.2',
      '4.3',
      '6.2',
      '7.1',
      '8.2',
      '8.3',
      '8.4',
      '8.5',
      '8.8',
      '9.1',
      '9.2',
      '10.8',
      '11.1',
      '11.9',
      '11.13',
      '12.7',
      '12.8',
    ]);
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
});
