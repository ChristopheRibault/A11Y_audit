import { describe, expect, it } from 'vitest';
import { findingSchema, MAX_EXCERPT_LENGTH } from '../../../model/index.ts';
import {
  placeholderFindings,
  selectPlaceholderOnly,
  type PlaceholderField,
  type PlaceholderOnlyField,
} from './placeholder.ts';

const field: PlaceholderOnlyField = {
  selector: '#recherche',
  html: '<input id="recherche" type="text" placeholder="Rechercher">',
  placeholder: 'Rechercher',
};

describe('placeholderFindings', () => {
  it('un champ relevé donne un constat certain 11.1.1, localisé', () => {
    expect(placeholderFindings([field])).toEqual([
      {
        criterion: '11.1',
        test: '11.1.1',
        detector: 'html-checks',
        ruleId: 'placeholder-only',
        level: 'certain',
        message:
          'Champ dont la seule indication est le placeholder (« Rechercher ») : aucune étiquette au sens du RGAA.',
        recommendation:
          'Associer une étiquette au champ : <label for>, aria-label, aria-labelledby ou title.',
        evidence: [{ kind: 'element', selector: '#recherche', html: field.html }],
      },
    ]);
  });

  it('un constat par champ, dans l’ordre reçu', () => {
    const other = { ...field, selector: '#autre', placeholder: 'Autre' };
    const findings = placeholderFindings([field, other]);
    expect(findings.map((f) => f.evidence[0])).toMatchObject([
      { selector: '#recherche' },
      { selector: '#autre' },
    ]);
  });

  it('aucun champ : aucun constat', () => {
    expect(placeholderFindings([])).toEqual([]);
  });

  it(`extrait HTML trop long : tronqué à ${MAX_EXCERPT_LENGTH} caractères, « … » compris`, () => {
    const long = {
      ...field,
      html: `<input placeholder="Rechercher" data-x="${'x'.repeat(2000)}">`,
    };
    const [finding] = placeholderFindings([long]);
    const html = finding?.evidence[0]?.kind === 'element' ? finding.evidence[0].html : undefined;
    expect(html).toHaveLength(MAX_EXCERPT_LENGTH);
    expect(html?.endsWith('…')).toBe(true);
  });

  it('tout constat produit est valide pour findingSchema', () => {
    for (const finding of placeholderFindings([field])) {
      expect(findingSchema.parse(finding)).toEqual(finding);
    }
  });
});

describe('selectPlaceholderOnly', () => {
  const raw: PlaceholderField = {
    selector: '#champ',
    html: '<input id="champ" placeholder="Nom">',
    placeholder: 'Nom',
    type: 'text',
    visible: true,
    ariaLabel: null,
    title: null,
    labelledByTexts: [],
    labelTexts: [],
  };

  it('placeholder seul : retenu, réduit au sélecteur, à l’extrait et au placeholder', () => {
    expect(selectPlaceholderOnly([raw])).toEqual([
      { selector: '#champ', html: raw.html, placeholder: 'Nom' },
    ]);
  });

  it.each<[string, Partial<PlaceholderField>]>([
    ['aria-label', { ariaLabel: 'Nom' }],
    ['title', { title: 'Nom' }],
    ['aria-labelledby vers un texte', { labelledByTexts: [null, 'Nom'] }],
    ['label associé', { labelTexts: ['Nom'] }],
  ])('étiqueté par %s : écarté', (_, label) => {
    expect(selectPlaceholderOnly([{ ...raw, ...label }])).toEqual([]);
  });

  it.each<[string, Partial<PlaceholderField>]>([
    ['aria-label blanc', { ariaLabel: '  ' }],
    ['title vide', { title: '' }],
    ['aria-labelledby vers un id introuvable', { labelledByTexts: [null] }],
    ['aria-labelledby vers un texte blanc', { labelledByTexts: [' '] }],
    ['label vide', { labelTexts: [' \n '] }],
  ])('%s : pas une étiquette, retenu', (_, label) => {
    expect(selectPlaceholderOnly([{ ...raw, ...label }])).toHaveLength(1);
  });

  it.each(['hidden', 'submit', 'reset', 'button', 'image'])('input type=%s : écarté', (type) => {
    expect(selectPlaceholderOnly([{ ...raw, type }])).toEqual([]);
  });

  it('textarea : retenu', () => {
    expect(selectPlaceholderOnly([{ ...raw, type: 'textarea' }])).toHaveLength(1);
  });

  it('champ non affiché : écarté', () => {
    expect(selectPlaceholderOnly([{ ...raw, visible: false }])).toEqual([]);
  });

  it('placeholder blanc : écarté (laissé à axe)', () => {
    expect(selectPlaceholderOnly([{ ...raw, placeholder: '   ' }])).toEqual([]);
  });

  it('ordre reçu conservé', () => {
    const second = { ...raw, selector: '#autre' };
    expect(selectPlaceholderOnly([raw, second]).map((f) => f.selector)).toEqual([
      '#champ',
      '#autre',
    ]);
  });
});
