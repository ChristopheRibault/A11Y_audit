import { describe, expect, it } from 'vitest';
import { findingSchema, MAX_EXCERPT_LENGTH } from '../../../model/index.ts';
import healthyJson from './__fixtures__/healthy.json' with { type: 'json' };
import imagesJson from './__fixtures__/images.json' with { type: 'json' };
import invalidJson from './__fixtures__/invalid.json' with { type: 'json' };
import legacyJson from './__fixtures__/legacy-doctype.json' with { type: 'json' };
import noDoctypeJson from './__fixtures__/no-doctype.json' with { type: 'json' };
import {
  nuResultsToDetectorResult,
  type NuConvertOptions,
  type NuMessage,
  type NuRawResults,
} from './convert.ts';

// Sorties réelles du Nu Html Checker 26.11.28 sur le DOM rendu des fixtures `fixtures/pages/`.
const invalid = invalidJson as NuRawResults;
const healthy = healthyJson as NuRawResults;
const legacy = legacyJson as NuRawResults;
const noDoctype = noDoctypeJson as NuRawResults;
const images = imagesJson as NuRawResults;

const VERSION = '26.11.28';
const HTML5 = { name: 'html', publicId: '', systemId: '' };
const HTML401 = {
  name: 'html',
  publicId: '-//W3C//DTD HTML 4.01//EN',
  systemId: 'http://www.w3.org/TR/html4/strict.dtd',
};
const LEGACY_WARNING =
  'Validation selon HTML (norme actuelle), pas selon le doctype déclaré : erreurs à confirmer.';

function convert(raw: NuRawResults, options: Partial<NuConvertOptions> = {}) {
  return nuResultsToDetectorResult(raw, {
    doctype: HTML5,
    maxFindings: 100,
    expectedVersion: VERSION,
    ...options,
  });
}

function results(...messages: NuMessage[]): NuRawResults {
  return { version: `${VERSION} (c15d66a)`, messages };
}

const error = (message: string, extra: Partial<NuMessage> = {}): NuMessage => ({
  type: 'error',
  message,
  extract: `<p>${message}</p>`,
  lastLine: 3,
  firstColumn: 5,
  lastColumn: 12,
  ...extra,
});

describe('nuResultsToDetectorResult : constats', () => {
  it('une erreur donne un constat certain 8.2.1, message préfixé, extrait et position', () => {
    const { findings } = convert(results(error('Duplicate ID “a”.')));
    expect(findings).toEqual([
      {
        criterion: '8.2',
        test: '8.2.1',
        detector: 'nu-html',
        ruleId: 'nu-html-error',
        level: 'certain',
        message: 'Code source invalide : Duplicate ID “a”.',
        evidence: [
          {
            kind: 'excerpt',
            label: 'DOM rendu, ligne 3, colonnes 5 à 12',
            value: '<p>Duplicate ID “a”.</p>',
          },
        ],
      },
    ]);
  });

  it('erreur sur plusieurs lignes : position « lignes x à y »', () => {
    const { findings } = convert(results(error('X', { firstLine: 2, lastLine: 4 })));
    expect(findings[0]?.evidence[0]).toMatchObject({ label: 'DOM rendu, lignes 2 à 4' });
  });

  // Ajouté en phase code (branches non exercées).
  it('erreur sur une seule ligne avec firstLine : position « ligne, colonnes »', () => {
    const { findings } = convert(results(error('X', { firstLine: 3, lastLine: 3 })));
    expect(findings[0]?.evidence[0]).toMatchObject({
      label: 'DOM rendu, ligne 3, colonnes 5 à 12',
    });
  });

  it('erreur avec une ligne sans colonnes : position « ligne »', () => {
    const message: NuMessage = { type: 'error', message: 'X', extract: 'x', lastLine: 7 };
    expect(convert(results(message)).findings[0]?.evidence[0]).toMatchObject({
      label: 'DOM rendu, ligne 7',
    });
  });

  it('erreur sans position : étiquette « DOM rendu »', () => {
    const message: NuMessage = { type: 'error', message: 'X', extract: 'x' };
    expect(convert(results(message)).findings[0]?.evidence[0]).toMatchObject({
      label: 'DOM rendu',
    });
  });

  it('erreur sans extrait : le message du validateur sert de preuve', () => {
    const message: NuMessage = { type: 'error', message: 'Bad value.', lastLine: 1 };
    expect(convert(results(message)).findings[0]?.evidence[0]).toMatchObject({
      value: 'Bad value.',
    });
  });

  it(`extrait trop long : tronqué à ${MAX_EXCERPT_LENGTH} caractères, « … » compris`, () => {
    const { findings } = convert(results(error('X', { extract: 'x'.repeat(2000) })));
    const evidence = findings[0]?.evidence[0];
    const value = evidence?.kind === 'excerpt' ? evidence.value : '';
    expect(value).toHaveLength(MAX_EXCERPT_LENGTH);
    expect(value.endsWith('…')).toBe(true);
  });

  it('page invalide : les erreurs HTML retenues, dans l’ordre du validateur', () => {
    expect(convert(invalid).findings.map((f) => f.message)).toEqual([
      'Code source invalide : Duplicate ID “doublon”.',
      'Code source invalide : Element “div” not allowed as child of element “ul” in this context. (Suppressing further errors from this subtree.)',
      'Code source invalide : The element “a” with the attribute “href” must not appear as a descendant of the “button” element.',
      'Code source invalide : The “font” element is obsolete. Use CSS instead.',
    ]);
  });

  it('page « images » : trois erreurs (alternatives manquantes), toutes 8.2', () => {
    const { findings } = convert(images);
    expect(findings).toHaveLength(3);
    expect(new Set(findings.map((f) => f.criterion))).toEqual(new Set(['8.2']));
  });

  it('page valide : ni constat, ni avertissement, notApplicable vide', () => {
    expect(convert(healthy)).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });
});

describe('nuResultsToDetectorResult : messages écartés', () => {
  it('erreur CSS : ignorée (le 8.2 porte sur le HTML)', () => {
    expect(convert(results(error("CSS: “colr”: Property “colr” doesn't exist."))).findings).toEqual(
      [],
    );
  });

  it('erreur sur le doctype : ignorée (relève du 8.1)', () => {
    expect(convert(noDoctype, { doctype: null }).findings).toEqual([]);
    expect(
      convert(results(error('Almost standards mode doctype. Expected “<!DOCTYPE html>”.')))
        .findings,
    ).toEqual([]);
  });

  it('info et avertissement du validateur : ignorés', () => {
    const info: NuMessage = { type: 'info', message: 'Trailing slash on void elements.' };
    const warning: NuMessage = { type: 'info', subType: 'warning', message: 'First occurrence.' };
    expect(convert(results(info, warning)).findings).toEqual([]);
  });

  it('non-document-error : erreur levée, avec le message du validateur', () => {
    const failure: NuMessage = { type: 'non-document-error', message: 'IO error: stream closed.' };
    expect(() => convert(results(failure))).toThrow('IO error: stream closed.');
  });
});

describe('nuResultsToDetectorResult : doctype de la page', () => {
  it('HTML5 avec about:legacy-compat : constats certains', () => {
    const doctype = { ...HTML5, systemId: 'about:legacy-compat' };
    expect(convert(results(error('X')), { doctype }).findings[0]?.level).toBe('certain');
  });

  // Ajoutés en phase code (mutants survivants).
  it('nom de doctype en majuscules : HTML5, constats certains', () => {
    const doctype = { ...HTML5, name: 'HTML' };
    expect(convert(results(error('X')), { doctype }).findings[0]?.level).toBe('certain');
  });

  it.each([
    ['nom autre que html', { ...HTML5, name: 'svg' }],
    ['identifiant public seul', { ...HTML5, publicId: '-//W3C//DTD HTML 4.01 Transitional//EN' }],
  ])('doctype non HTML5 (%s) : constats à vérifier', (_, doctype) => {
    expect(convert(results(error('X')), { doctype }).findings[0]?.level).toBe('review');
  });

  it('doctype HTML 4.01 : constats à vérifier, et un avertissement', () => {
    const result = convert(legacy, { doctype: HTML401 });
    expect(result.findings.map((f) => [f.message, f.level])).toEqual([
      ['Code source invalide : Duplicate ID “doublon”.', 'review'],
    ]);
    expect(result.warnings).toEqual([LEGACY_WARNING]);
  });

  // Modifié après le Jalon A : la page n'a pas de doctype « déclaré », le message le dit.
  it('doctype absent : constats à vérifier, et un avertissement propre à ce cas', () => {
    const result = convert(results(error('X')), { doctype: null });
    expect(result.findings[0]?.level).toBe('review');
    expect(result.warnings).toEqual([
      'Page sans doctype : validation selon HTML (norme actuelle), erreurs à confirmer.',
    ]);
  });

  it('doctype non HTML5 sans erreur retenue : pas d’avertissement', () => {
    expect(convert(noDoctype, { doctype: null }).warnings).toEqual([]);
  });
});

describe('nuResultsToDetectorResult : plafond', () => {
  const many = (n: number) =>
    results(...Array.from({ length: n }, (_, i) => error(`Erreur ${i + 1}.`)));

  it('au-delà du plafond : les premiers constats, et le total en avertissement', () => {
    const result = convert(many(5), { maxFindings: 3 });
    expect(result.findings.map((f) => f.message)).toEqual([
      'Code source invalide : Erreur 1.',
      'Code source invalide : Erreur 2.',
      'Code source invalide : Erreur 3.',
    ]);
    expect(result.warnings).toEqual(['5 erreurs de validation, 3 relevées.']);
  });

  it('au plafond exactement : pas d’avertissement', () => {
    const result = convert(many(3), { maxFindings: 3 });
    expect(result.findings).toHaveLength(3);
    expect(result.warnings).toEqual([]);
  });

  it('le plafond compte les erreurs retenues, pas les messages écartés', () => {
    const raw = results(error('CSS: x'), error('Erreur 1.'), { type: 'info', message: 'i' });
    expect(convert(raw, { maxFindings: 1 }).warnings).toEqual([]);
  });
});

describe('nuResultsToDetectorResult : version', () => {
  it('version annoncée commençant par la version attendue : pas d’avertissement', () => {
    expect(convert(healthy).warnings).toEqual([]);
  });

  // Ajouté en phase code (branche non exercée).
  it('version annoncée exactement égale, sans suffixe : pas d’avertissement', () => {
    expect(convert({ ...healthy, version: VERSION }).warnings).toEqual([]);
  });

  it('version inattendue : avertissement', () => {
    const result = convert({ ...healthy, version: '25.1.1 (abc)' });
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]).toContain('25.1.1 (abc)');
    expect(result.warnings[0]).toContain(VERSION);
  });

  it('version absente : avertissement', () => {
    expect(convert({ messages: [] }).warnings).toHaveLength(1);
  });
});

describe('nuResultsToDetectorResult : propriétés', () => {
  it('même entrée, même sortie', () => {
    expect(convert(invalid)).toEqual(convert(invalid));
  });

  it('tout constat produit est valide pour findingSchema', () => {
    const all = [invalid, images].flatMap((raw) => convert(raw).findings);
    expect(all.length).toBeGreaterThan(0);
    for (const finding of all) expect(findingSchema.parse(finding)).toEqual(finding);
  });
});
