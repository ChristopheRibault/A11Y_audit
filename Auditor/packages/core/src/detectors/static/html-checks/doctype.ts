import type { PageSnapshot } from '../../../collect/index.ts';
import type { Finding } from '../../../model/index.ts';
import { HTML_CHECKS_DETECTOR_ID } from './ids.ts';

export interface KnownDoctype {
  label: string;
  publicId: string;
  systemId: string;
}

/** Doctypes reconnus valides (HTML5 et liste W3C « Recommended Doctype Declarations » retenue). */
export const KNOWN_DOCTYPES: readonly KnownDoctype[] = [
  { label: 'HTML5', publicId: '', systemId: '' },
  { label: 'HTML5 (about:legacy-compat)', publicId: '', systemId: 'about:legacy-compat' },
  {
    label: 'HTML 4.01 Strict',
    publicId: '-//W3C//DTD HTML 4.01//EN',
    systemId: 'http://www.w3.org/TR/html4/strict.dtd',
  },
  {
    label: 'HTML 4.01 Transitional',
    publicId: '-//W3C//DTD HTML 4.01 Transitional//EN',
    systemId: 'http://www.w3.org/TR/html4/loose.dtd',
  },
  {
    label: 'HTML 4.01 Frameset',
    publicId: '-//W3C//DTD HTML 4.01 Frameset//EN',
    systemId: 'http://www.w3.org/TR/html4/frameset.dtd',
  },
  {
    label: 'XHTML 1.0 Strict',
    publicId: '-//W3C//DTD XHTML 1.0 Strict//EN',
    systemId: 'http://www.w3.org/TR/xhtml1/DTD/xhtml1-strict.dtd',
  },
  {
    label: 'XHTML 1.0 Transitional',
    publicId: '-//W3C//DTD XHTML 1.0 Transitional//EN',
    systemId: 'http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd',
  },
  {
    label: 'XHTML 1.0 Frameset',
    publicId: '-//W3C//DTD XHTML 1.0 Frameset//EN',
    systemId: 'http://www.w3.org/TR/xhtml1/DTD/xhtml1-frameset.dtd',
  },
  {
    label: 'XHTML 1.1',
    publicId: '-//W3C//DTD XHTML 1.1//EN',
    systemId: 'http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd',
  },
  {
    label: 'XHTML Basic 1.1',
    publicId: '-//W3C//DTD XHTML Basic 1.1//EN',
    systemId: 'http://www.w3.org/TR/xhtml-basic/xhtml-basic11.dtd',
  },
];

type Doctype = NonNullable<PageSnapshot['doctype']>;

/** Début du DOM rendu montré quand le doctype manque. */
const DOM_START_LENGTH = 200;

function isKnown({ name, publicId, systemId }: Doctype): boolean {
  return (
    name.toLowerCase() === 'html' &&
    KNOWN_DOCTYPES.some((known) => known.publicId === publicId && known.systemId === systemId)
  );
}

/** Déclaration reconstituée à partir du nom et des identifiants relevés dans le DOM. */
function declaration({ name, publicId, systemId }: Doctype): string {
  const parts = [name];
  if (publicId !== '') parts.push('PUBLIC', `"${publicId}"`);
  else if (systemId !== '') parts.push('SYSTEM');
  if (systemId !== '') parts.push(`"${systemId}"`);
  return `<!DOCTYPE ${parts.join(' ')}>`;
}

/**
 * Contrôle 8.1 sur l'instantané. Pure. Le navigateur ignore un doctype placé après le début du document :
 * absent et mal placé sont indiscernables dans le DOM.
 */
export function checkDoctype(snapshot: Pick<PageSnapshot, 'doctype' | 'dom'>): Finding[] {
  const { doctype } = snapshot;
  if (doctype === null) {
    return [
      {
        criterion: '8.1',
        detector: HTML_CHECKS_DETECTOR_ID,
        ruleId: 'doctype-missing',
        level: 'certain',
        message:
          "La page n'a pas de type de document (doctype), ou il n'est pas placé avant la balise <html>.",
        recommendation: 'Ajouter <!DOCTYPE html> en toute première ligne du document.',
        evidence: [
          {
            kind: 'excerpt',
            label: 'Début du DOM rendu',
            value: snapshot.dom.slice(0, DOM_START_LENGTH),
          },
        ],
      },
    ];
  }
  if (isKnown(doctype)) return [];
  return [
    {
      criterion: '8.1',
      test: '8.1.2',
      detector: HTML_CHECKS_DETECTOR_ID,
      ruleId: 'doctype-unknown',
      level: 'review',
      message: 'Type de document inhabituel : validité à vérifier.',
      evidence: [{ kind: 'excerpt', label: 'Doctype', value: declaration(doctype) }],
    },
  ];
}
