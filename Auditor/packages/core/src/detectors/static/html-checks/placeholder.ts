import type { Finding } from '../../../model/index.ts';
import { truncateExcerpt } from '../../excerpt.ts';
import { HTML_CHECKS_DETECTOR_ID } from './ids.ts';

/** Champ ayant un attribut `placeholder`, relevé tel quel dans la page. */
export interface PlaceholderField {
  selector: string;
  html: string;
  placeholder: string;
  /** `type` d'un `input`, `textarea` sinon. */
  type: string;
  /** Champ affiché (`checkVisibility()`). */
  visible: boolean;
  ariaLabel: string | null;
  title: string | null;
  /** Texte de chaque élément référencé par `aria-labelledby` ; `null` : id introuvable. */
  labelledByTexts: (string | null)[];
  /** Texte de chaque `<label>` associé (par `for` ou englobant). */
  labelTexts: string[];
}

/** Champ dont la seule indication est le placeholder. */
export interface PlaceholderOnlyField {
  selector: string;
  html: string;
  placeholder: string;
}

/**
 * Exécuté dans la page (passé à `page.evaluate`) : champs `input` et `textarea` du document principal
 * ayant un attribut `placeholder`, relevés sans jugement. Autonome : ni import ni fonction extérieure.
 * Sélecteur : `#id` si l'id est unique, sinon chemin depuis `body` par `:nth-of-type`.
 */
export function extractPlaceholderFields(): PlaceholderField[] {
  const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'input[placeholder], textarea[placeholder]',
  );
  return Array.from(fields, (field) => {
    const steps: string[] = [];
    let el: Element = field;
    for (let parent = el.parentElement; el !== document.body && parent; parent = el.parentElement) {
      const rank = Array.from(parent.children).filter((c) => c.localName === el.localName);
      steps.unshift(`${el.localName}:nth-of-type(${rank.indexOf(el) + 1})`);
      el = parent;
    }
    const byId = field.id === '' ? '' : `#${CSS.escape(field.id)}`;
    const unique = byId !== '' && document.querySelectorAll(byId).length === 1;
    const refs = (field.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
    return {
      selector: unique ? byId : ['body', ...steps].join(' > '),
      html: field.outerHTML,
      placeholder: field.getAttribute('placeholder') ?? '',
      type: field instanceof HTMLInputElement ? field.type : 'textarea',
      visible: field.checkVisibility(),
      ariaLabel: field.getAttribute('aria-label'),
      title: field.getAttribute('title'),
      labelledByTexts: refs.map((ref) => document.getElementById(ref)?.textContent ?? null),
      labelTexts: Array.from(field.labels ?? [], (label) => label.textContent),
    };
  });
}

/** Types d'`input` qui ne sont pas des champs de saisie (ou pas affichés). */
const NOT_INPUT_FIELDS = new Set(['hidden', 'submit', 'reset', 'button', 'image']);

const filled = (text: string | null): boolean => (text ?? '').trim() !== '';

/** Un des moyens d'étiquetage du test 11.1.1 est-il présent, avec un texte ? */
function hasLabel(field: PlaceholderField): boolean {
  return (
    filled(field.ariaLabel) ||
    filled(field.title) ||
    field.labelledByTexts.some(filled) ||
    field.labelTexts.some(filled)
  );
}

/**
 * Champs affichés dont le placeholder (non vide) est la seule indication. Pure.
 * Sans placeholder ni étiquette, le champ est laissé à axe (règle `label`).
 */
export function selectPlaceholderOnly(fields: readonly PlaceholderField[]): PlaceholderOnlyField[] {
  return fields
    .filter(
      (field) =>
        !NOT_INPUT_FIELDS.has(field.type) &&
        field.visible &&
        filled(field.placeholder) &&
        !hasLabel(field),
    )
    .map(({ selector, html, placeholder }) => ({ selector, html, placeholder }));
}

/** Champs relevés → constats 11.1 (test 11.1.1), un par champ, dans l'ordre reçu. Pure. */
export function placeholderFindings(fields: readonly PlaceholderOnlyField[]): Finding[] {
  return fields.map((field) => ({
    criterion: '11.1',
    test: '11.1.1',
    detector: HTML_CHECKS_DETECTOR_ID,
    ruleId: 'placeholder-only',
    level: 'certain',
    message: `Champ dont la seule indication est le placeholder (« ${field.placeholder} ») : aucune étiquette au sens du RGAA.`,
    recommendation:
      'Associer une étiquette au champ : <label for>, aria-label, aria-labelledby ou title.',
    evidence: [{ kind: 'element', selector: field.selector, html: truncateExcerpt(field.html) }],
  }));
}
