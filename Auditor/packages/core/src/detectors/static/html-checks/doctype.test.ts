import { describe, expect, it } from 'vitest';
import { findingSchema } from '../../../model/index.ts';
import { checkDoctype, KNOWN_DOCTYPES } from './doctype.ts';

const DOM_WITHOUT_DOCTYPE = `<html lang="fr"><head><title>Sans doctype</title></head><body>${'x'.repeat(300)}</body></html>`;

function snapshot(
  doctype: { name: string; publicId: string; systemId: string } | null,
  dom = '<!DOCTYPE html><html></html>',
) {
  return { doctype, dom };
}

const html5 = { name: 'html', publicId: '', systemId: '' };

/** Doctypes reconnus : HTML5 et liste W3C « Recommended Doctype Declarations » retenue. */
const known: [string, string, string][] = [
  ['HTML5', '', ''],
  ['HTML5 (about:legacy-compat)', '', 'about:legacy-compat'],
  ['HTML 4.01 Strict', '-//W3C//DTD HTML 4.01//EN', 'http://www.w3.org/TR/html4/strict.dtd'],
  [
    'HTML 4.01 Transitional',
    '-//W3C//DTD HTML 4.01 Transitional//EN',
    'http://www.w3.org/TR/html4/loose.dtd',
  ],
  [
    'HTML 4.01 Frameset',
    '-//W3C//DTD HTML 4.01 Frameset//EN',
    'http://www.w3.org/TR/html4/frameset.dtd',
  ],
  [
    'XHTML 1.0 Strict',
    '-//W3C//DTD XHTML 1.0 Strict//EN',
    'http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd',
  ],
  [
    'XHTML 1.0 Transitional',
    '-//W3C//DTD XHTML 1.0 Transitional//EN',
    'http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd',
  ],
  [
    'XHTML 1.0 Frameset',
    '-//W3C//DTD XHTML 1.0 Frameset//EN',
    'http://www.w3.org/TR/xhtml1/DTD/xhtml1-frameset.dtd',
  ],
  ['XHTML 1.1', '-//W3C//DTD XHTML 1.1//EN', 'http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd'],
  [
    'XHTML Basic 1.1',
    '-//W3C//DTD XHTML Basic 1.1//EN',
    'http://www.w3.org/TR/xhtml-basic/xhtml-basic11.dtd',
  ],
];

describe('checkDoctype : doctype absent', () => {
  it('constat certain 8.1, sans test, avec le début du DOM rendu en preuve', () => {
    expect(checkDoctype(snapshot(null, DOM_WITHOUT_DOCTYPE))).toEqual([
      {
        criterion: '8.1',
        detector: 'html-checks',
        ruleId: 'doctype-missing',
        level: 'certain',
        message:
          "La page n'a pas de type de document (doctype), ou il n'est pas placé avant la balise <html>.",
        recommendation: 'Ajouter <!DOCTYPE html> en toute première ligne du document.',
        evidence: [
          {
            kind: 'excerpt',
            label: 'Début du DOM rendu',
            value: DOM_WITHOUT_DOCTYPE.slice(0, 200),
          },
        ],
      },
    ]);
  });
});

describe('checkDoctype : doctypes reconnus', () => {
  it('la liste des doctypes reconnus est celle de la spec', () => {
    expect(KNOWN_DOCTYPES.map((d) => [d.label, d.publicId, d.systemId])).toEqual(known);
  });

  it.each(known)('%s : aucun constat', (_, publicId, systemId) => {
    expect(checkDoctype(snapshot({ name: 'html', publicId, systemId }))).toEqual([]);
  });

  it('nom en majuscules : reconnu (casse ignorée)', () => {
    expect(checkDoctype(snapshot({ ...html5, name: 'HTML' }))).toEqual([]);
  });
});

describe('checkDoctype : doctype inhabituel', () => {
  it('HTML 3.2 : constat à vérifier 8.1.2, avec le doctype reconstitué', () => {
    const doctype = { name: 'html', publicId: '-//W3C//DTD HTML 3.2 Final//EN', systemId: '' };
    expect(checkDoctype(snapshot(doctype))).toEqual([
      {
        criterion: '8.1',
        test: '8.1.2',
        detector: 'html-checks',
        ruleId: 'doctype-unknown',
        level: 'review',
        message: 'Type de document inhabituel : validité à vérifier.',
        evidence: [
          {
            kind: 'excerpt',
            label: 'Doctype',
            value: '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 3.2 Final//EN">',
          },
        ],
      },
    ]);
  });

  it('HTML 4.01 Transitional sans identifiant système : inhabituel', () => {
    const doctype = {
      name: 'html',
      publicId: '-//W3C//DTD HTML 4.01 Transitional//EN',
      systemId: '',
    };
    expect(checkDoctype(snapshot(doctype))).toMatchObject([{ ruleId: 'doctype-unknown' }]);
  });

  it('nom autre que html : inhabituel', () => {
    expect(checkDoctype(snapshot({ ...html5, name: 'svg' }))).toMatchObject([
      { ruleId: 'doctype-unknown', evidence: [{ value: '<!DOCTYPE svg>' }] },
    ]);
  });

  it('identifiant système seul : reconstitué avec SYSTEM', () => {
    const doctype = { name: 'html', publicId: '', systemId: 'http://exemple.fr/perso.dtd' };
    expect(checkDoctype(snapshot(doctype))).toMatchObject([
      { evidence: [{ value: '<!DOCTYPE html SYSTEM "http://exemple.fr/perso.dtd">' }] },
    ]);
  });

  it('identifiants public et système : reconstitués tous deux', () => {
    const doctype = { name: 'html', publicId: '-//Perso//DTD//FR', systemId: 'perso.dtd' };
    expect(checkDoctype(snapshot(doctype))).toMatchObject([
      { evidence: [{ value: '<!DOCTYPE html PUBLIC "-//Perso//DTD//FR" "perso.dtd">' }] },
    ]);
  });
});

describe('checkDoctype : propriétés', () => {
  it('tout constat produit est valide pour findingSchema', () => {
    const findings = [
      ...checkDoctype(snapshot(null, DOM_WITHOUT_DOCTYPE)),
      ...checkDoctype(snapshot({ ...html5, name: 'svg' })),
    ];
    expect(findings).toHaveLength(2);
    for (const finding of findings) expect(findingSchema.parse(finding)).toEqual(finding);
  });
});
