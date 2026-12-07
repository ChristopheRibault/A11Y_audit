import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { criterionIdSchema, testIdSchema } from '../model/index.ts';
import { compareCriterionIds, loadRgaaReferential, UnknownCriterionError } from './index.ts';

const OFFICIAL_FILE = new URL('./data/rgaa-4.1.2/criteres.json', import.meta.url);
const SOURCE_FILE = new URL('./data/rgaa-4.1.2/SOURCE.md', import.meta.url);
const EXPECTED_SHA256 = '25f71c18150d15514253badd883d0c62e329bc3928814779dc4b41497002a13a';

describe('fichier officiel embarqué', () => {
  it('a l’empreinte SHA-256 consignée (aucune modification, aucun reformatage)', () => {
    const sha256 = createHash('sha256').update(readFileSync(OFFICIAL_FILE)).digest('hex');
    expect(sha256).toBe(EXPECTED_SHA256);
  });

  it('a une empreinte identique à celle de SOURCE.md', () => {
    expect(readFileSync(SOURCE_FILE, 'utf8')).toContain(EXPECTED_SHA256);
  });
});

describe('loadRgaaReferential("4.1.2")', () => {
  const rgaa = loadRgaaReferential('4.1.2');

  it('porte sa version', () => {
    expect(rgaa.version).toBe('4.1.2');
  });

  it('compte 13 thématiques, 106 critères et 258 tests', () => {
    expect(rgaa.themes).toHaveLength(13);
    expect(rgaa.criteria).toHaveLength(106);
    expect(rgaa.criteria.flatMap((c) => c.tests)).toHaveLength(258);
  });

  it('a les intitulés officiels des 13 thématiques', () => {
    expect(rgaa.themes.map((t) => `${t.number} ${t.title}`)).toEqual([
      '1 Images',
      '2 Cadres',
      '3 Couleurs',
      '4 Multimédia',
      '5 Tableaux',
      '6 Liens',
      '7 Scripts',
      '8 Éléments obligatoires',
      '9 Structuration de l’information',
      '10 Présentation de l’information',
      '11 Formulaires',
      '12 Navigation',
      '13 Consultation',
    ]);
  });

  it('a les bons effectifs par thématique', () => {
    const counts = rgaa.themes.map((t) => rgaa.criteria.filter((c) => c.theme === t.number).length);
    expect(counts).toEqual([9, 2, 3, 13, 8, 2, 5, 10, 4, 14, 13, 11, 12]);
  });

  it('liste les critères dans l’ordre du référentiel', () => {
    const ids = rgaa.criteria.map((c) => c.id);
    expect(ids.slice(0, 11)).toEqual([
      '1.1',
      '1.2',
      '1.3',
      '1.4',
      '1.5',
      '1.6',
      '1.7',
      '1.8',
      '1.9',
      '2.1',
      '2.2',
    ]);
    expect(ids.at(-1)).toBe('13.12');
    expect(ids).toEqual([...ids].sort(compareCriterionIds));
  });

  it('produit des identifiants conformes aux schémas de l’étape 0.2', () => {
    for (const criterion of rgaa.criteria) {
      expect(criterionIdSchema.safeParse(criterion.id).success).toBe(true);
      for (const test of criterion.tests) {
        expect(testIdSchema.safeParse(test.id).success).toBe(true);
        expect(test.id.startsWith(`${criterion.id}.`)).toBe(true);
      }
    }
  });

  it('renvoie le même objet à chaque chargement', () => {
    expect(loadRgaaReferential('4.1.2')).toBe(rgaa);
  });
});

// Le texte officiel utilise une espace insécable (\u00a0) avant « ? », « ; » et « : » : elle est conservée telle quelle.
describe('exemples vérifiés contre le site officiel', () => {
  const rgaa = loadRgaaReferential('4.1.2');

  it('1.1 : images porteuses d’information', () => {
    const c = rgaa.get('1.1');
    expect(c.title).toBe(
      'Chaque [image porteuse d’information](#image-porteuse-d-information) a-t-elle une [alternative textuelle](#alternative-textuelle-image)\u00a0?',
    );
    expect(c.tests).toHaveLength(8);
    expect(c.tests[0]?.id).toBe('1.1.1');
    expect(c.wcag).toEqual(['1.1.1 Non-text Content (A)']);
    expect(c.techniques).toEqual(['H36', 'H37', 'H53', 'F65', 'H24']);
  });

  it('1.1.5 : test sur plusieurs lignes (question puis conditions)', () => {
    const test = rgaa.get('1.1').tests.find((t) => t.id === '1.1.5');
    expect(test?.text).toEqual([
      'Chaque image vectorielle (balise `<svg>`) [porteuse d’information](#image-porteuse-d-information), vérifie-t-elle ces conditions\u00a0?',
      'La balise `<svg>` possède un attribut WAI-ARIA `role="img"`\u00a0;',
      'La balise `<svg>` a une [alternative textuelle](#alternative-textuelle-image).',
    ]);
  });

  it('1.6 : dix tests, 1.6.10 en dernier', () => {
    const ids = rgaa.get('1.6').tests.map((t) => t.id);
    expect(ids).toHaveLength(10);
    expect(ids.at(-2)).toBe('1.6.9');
    expect(ids.at(-1)).toBe('1.6.10');
  });

  it('3.2 : cas particuliers avec liste à puces mise à plat', () => {
    const cases = rgaa.get('3.2').particularCases;
    expect(cases).toContain(
      'Dans ces situations, les critères sont non applicables pour ces éléments\u00a0:',
    );
    expect(cases).toContain('- Le texte ou l’image de texte est purement décoratif\u00a0;');
    expect(cases.every((line) => typeof line === 'string')).toBe(true);
  });

  it('8.3 : langue par défaut', () => {
    const c = rgaa.get('8.3');
    expect(c.theme).toBe(8);
    expect(c.title).toBe(
      'Dans chaque page web, la [langue par défaut](#langue-par-defaut) est-elle présente\u00a0?',
    );
    expect(c.wcag).toEqual(['3.1.1 Language of Page (A)']);
  });

  it('10.11 : reflow', () => {
    const c = rgaa.get('10.11');
    expect(c.number).toBe(11);
    expect(c.tests.map((t) => t.id)).toEqual(['10.11.1', '10.11.2']);
    expect(c.wcag).toEqual(['1.4.10 Reflow (AA)']);
  });

  it('13.12 : dernier critère, sans technique', () => {
    const c = rgaa.get('13.12');
    expect(c.tests).toHaveLength(3);
    expect(c.wcag).toEqual(['2.5.4 Motion Actuation (A)']);
    expect(c.techniques).toEqual([]);
  });
});

describe('critère inconnu', () => {
  const rgaa = loadRgaaReferential('4.1.2');

  it.each(['1.99', '14.1', '?', '', '1.1.1', '01.1'])('%j : has renvoie false', (id) => {
    expect(rgaa.has(id)).toBe(false);
  });

  it.each(['1.99', '14.1', '?', '', '1.1.1', '01.1'])(
    '%j : get lève UnknownCriterionError',
    (id) => {
      expect(() => rgaa.get(id)).toThrow(UnknownCriterionError);
    },
  );

  it('le message cite l’identifiant et la version', () => {
    expect(() => rgaa.get('14.1')).toThrow(/14\.1.*4\.1\.2|4\.1\.2.*14\.1/);
  });

  it('has renvoie true pour un critère existant', () => {
    expect(rgaa.has('10.11')).toBe(true);
  });
});
