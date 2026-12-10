import { describe, expect, it } from 'vitest';
import { findingSchema } from '../../../model/index.ts';
import { analyzeLabelConsistency } from './analyze.ts';
import { onlyFinding, outcomeOf, ruleIdsOf } from './analyze-test-helpers.fixture.ts';
import { features, field, pageData } from './site-features.fixture.ts';

const email = (selector: string, label: string) =>
  field(selector, label, { type: 'email', autocomplete: 'email' });

describe('analyzeLabelConsistency : 11.3 (spec 4.2 §9)', () => {
  it('11.3 couvert sur chaque page relevée, même sans champ', () => {
    const analysis = analyzeLabelConsistency([
      pageData('page-1'),
      pageData('page-2', features(), { group: 'blog' }),
    ]);
    for (const id of ['page-1', 'page-2']) {
      expect(outcomeOf(analysis, id)).toEqual({
        criteria: ['11.3'],
        result: { findings: [], notApplicable: [], warnings: [] },
      });
    }
  });

  it('même fonction, deux étiquettes dans la page : 11.3.1 label-inconsistent', () => {
    const analysis = analyzeLabelConsistency([
      pageData('page-1', features({ fields: [email('#a', 'Courriel'), email('#b', 'E-mail')] })),
    ]);
    const finding = onlyFinding(analysis, 'page-1');
    expect(finding).toMatchObject({
      criterion: '11.3',
      test: '11.3.1',
      detector: 'site-consistency',
      ruleId: 'label-inconsistent',
      level: 'review',
    });
    expect(finding.evidence).toEqual(
      expect.arrayContaining([
        { kind: 'element', selector: '#a' },
        { kind: 'element', selector: '#b' },
        expect.objectContaining({ kind: 'excerpt', value: 'Courriel' }),
        expect.objectContaining({ kind: 'excerpt', value: 'E-mail' }),
      ]),
    );
    expect(findingSchema.safeParse(finding).success).toBe(true);
  });

  it('étiquettes égales après normalisation : aucun constat', () => {
    const analysis = analyzeLabelConsistency([
      pageData(
        'page-1',
        features({ fields: [email('#a', 'Courriel *'), email('#b', 'courriel :')] }),
      ),
    ]);
    expect(ruleIdsOf(analysis, 'page-1')).toEqual([]);
  });

  it('adresse de livraison et de facturation : fonctions distinctes, aucun constat', () => {
    const fields = [
      field('#l', 'Adresse de livraison', { autocomplete: 'shipping street-address' }),
      field('#f', 'Adresse de facturation', { autocomplete: 'billing street-address' }),
    ];
    expect(
      ruleIdsOf(analyzeLabelConsistency([pageData('page-1', features({ fields }))]), 'page-1'),
    ).toEqual([]);
  });

  it('champ sans clé de fonction, ou sans étiquette : ignoré', () => {
    const fields = [
      field('#x', 'Message'),
      field('#y', 'Autre message'),
      email('#a', 'Courriel'),
      email('#b', ''),
    ];
    expect(
      ruleIdsOf(analyzeLabelConsistency([pageData('page-1', features({ fields }))]), 'page-1'),
    ).toEqual([]);
  });

  it('d’une page à l’autre : 11.3.2 sur la page qui diffère de la référence, citée', () => {
    const analysis = analyzeLabelConsistency([
      pageData('page-1'),
      pageData('page-2', features({ fields: [email('#news', 'Courriel')] })),
      pageData('page-3', features({ fields: [email('#news', 'Adresse électronique')] })),
      pageData('page-4', features({ fields: [email('#news', 'Courriel *')] })),
    ]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual([]);
    expect(ruleIdsOf(analysis, 'page-4')).toEqual([]);
    const finding = onlyFinding(analysis, 'page-3');
    expect(finding).toMatchObject({
      criterion: '11.3',
      test: '11.3.2',
      ruleId: 'label-inconsistent-across-pages',
      level: 'review',
    });
    expect(finding.message).toContain('page-2');
    expect(finding.evidence).toEqual(
      expect.arrayContaining([
        { kind: 'element', selector: '#news' },
        expect.objectContaining({ kind: 'excerpt', value: 'Adresse électronique' }),
        expect.objectContaining({ kind: 'excerpt', value: 'Courriel' }),
      ]),
    );
  });

  it('une des étiquettes de la page égale à la référence : pas de constat 11.3.2', () => {
    const analysis = analyzeLabelConsistency([
      pageData('page-1', features({ fields: [email('#a', 'Courriel')] })),
      pageData('page-2', features({ fields: [email('#a', 'Courriel'), email('#b', 'E-mail')] })),
    ]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual(['label-inconsistent']);
  });

  it('ensembles distincts : étiquettes non comparées entre eux', () => {
    const analysis = analyzeLabelConsistency([
      pageData('page-1', features({ fields: [email('#a', 'Courriel')] })),
      pageData('page-2', features({ fields: [email('#a', 'E-mail')] }), { group: 'blog' }),
    ]);
    expect(ruleIdsOf(analysis, 'page-2')).toEqual([]);
  });
});
