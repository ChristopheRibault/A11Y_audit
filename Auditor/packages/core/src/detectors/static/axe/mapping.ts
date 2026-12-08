import type { CriterionId, TestId } from '../../../model/index.ts';

/**
 * Cible d'une règle. `indicative` : la règle ne vérifie qu'un détail du critère ; ses constats comptent,
 * mais elle ne rend pas le critère couvert (sans constat, il reste « non évalué »).
 */
export interface AxeRuleTarget {
  criterion: CriterionId;
  test?: TestId;
  indicative?: true;
}

/** Règle axe-core → critères RGAA (et test, quand il est connu). Une règle peut viser plusieurs critères. */
export type AxeRuleMapping = Readonly<Record<string, readonly AxeRuleTarget[]>>;

/**
 * Correspondance des règles axe-core 4.14.1 (étapes 1.3 et 1.6). Chaque règle installée est rattachée ici,
 * ignorée (`AXE_IGNORED_RULES`) ou traitée en avertissement (`AXE_INCOMPLETE_AS_WARNING`).
 * Le test RGAA vient de l'étiquette `RGAA-x.y.z` posée par Deque sur la règle ; les règles sans étiquette
 * sont rattachées par analyse, sans test sauf mention. `indicative` : la règle ne vérifie qu'un détail
 * du critère, qui n'est donc pas réputé couvert. Toute règle absente produit des constats `?`.
 */
export const AXE_RULE_CRITERIA: AxeRuleMapping = {
  // 1.1 Images porteuses d'information : alternative textuelle
  'image-alt': [{ criterion: '1.1', test: '1.1.1' }],
  'role-img-alt': [{ criterion: '1.1', test: '1.1.1' }],
  'area-alt': [{ criterion: '1.1', test: '1.1.2' }],
  'input-image-alt': [{ criterion: '1.1', test: '1.1.3' }],
  'server-side-image-map': [{ criterion: '1.1', test: '1.1.4' }],
  'svg-img-alt': [{ criterion: '1.1', test: '1.1.5' }],
  'object-alt': [{ criterion: '1.1', test: '1.1.6' }],
  // 1.2 Images de décoration ignorées (indicatif : élément décoratif pourtant exposé)
  'presentation-role-conflict': [{ criterion: '1.2', indicative: true }],
  // 1.3 Alternative pertinente (indicatif : alternative qui répète le texte voisin)
  'image-redundant-alt': [{ criterion: '1.3', indicative: true }],
  // 2.1 Cadres : titre
  'frame-title': [{ criterion: '2.1', test: '2.1.1' }],
  // 2.2 Cadres : titre pertinent
  'frame-title-unique': [{ criterion: '2.2', test: '2.2.1' }],
  // 3.2 Contraste du texte
  'color-contrast': [{ criterion: '3.2', test: '3.2.1' }],
  // 4.3 Médias temporels synchronisés : sous-titres
  'video-caption': [{ criterion: '4.3', test: '4.3.1' }],
  // 4.10 Son déclenché automatiquement
  'no-autoplay-audio': [{ criterion: '4.10', test: '4.10.1' }],
  // 5.2 Tableau complexe : résumé pertinent (best-practice)
  'table-duplicate-name': [{ criterion: '5.2', test: '5.2.1' }],
  // 5.4 Tableau : titre correctement associé (expérimentale)
  'table-fake-caption': [{ criterion: '5.4', test: '5.4.1' }],
  // 5.6 Tableau : en-têtes correctement déclarés (best-practice)
  'empty-table-header': [{ criterion: '5.6' }],
  // 5.7 Tableau : association cellules / en-têtes
  'th-has-data-cells': [{ criterion: '5.7', test: '5.7.1' }],
  'td-headers-attr': [{ criterion: '5.7', test: '5.7.4' }],
  'td-has-header': [{ criterion: '5.7', test: '5.7.4' }],
  'scope-attr-valid': [{ criterion: '5.7' }],
  // 6.1 Liens explicites (indicatif : nom accessible qui ne reprend pas l'intitulé visible)
  'label-content-name-mismatch': [{ criterion: '6.1', test: '6.1.5', indicative: true }],
  // 6.2 Liens : intitulé
  'link-name': [{ criterion: '6.2', test: '6.2.1' }],
  // 7.1 Scripts : compatibilité avec les technologies d'assistance
  'aria-allowed-attr': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-conditional-attr': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-deprecated-role': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-prohibited-attr': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-required-attr': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-roles': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-tab-name': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-toggle-field-name': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-valid-attr': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-valid-attr-value': [{ criterion: '7.1', test: '7.1.1' }],
  'nested-interactive': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-braille-equivalent': [{ criterion: '7.1' }],
  'aria-tooltip-name': [{ criterion: '7.1' }],
  'summary-name': [{ criterion: '7.1' }],
  'aria-allowed-role': [{ criterion: '7.1' }],
  'aria-dialog-name': [{ criterion: '7.1' }],
  'aria-text': [{ criterion: '7.1' }],
  'aria-treeitem-name': [{ criterion: '7.1' }],
  // 7.3 Scripts : contrôlables au clavier
  'frame-focusable-content': [{ criterion: '7.3', test: '7.3.2' }],
  'scrollable-region-focusable': [{ criterion: '7.3', test: '7.3.2' }],
  // 8.2 Code source valide (identifiants référencés par ARIA)
  'duplicate-id-aria': [{ criterion: '8.2', test: '8.2.1' }],
  // 8.3 Langue par défaut
  'html-has-lang': [{ criterion: '8.3', test: '8.3.1' }],
  'html-xml-lang-mismatch': [{ criterion: '8.3', test: '8.3.1' }],
  // 8.4 Langue par défaut pertinente
  'html-lang-valid': [{ criterion: '8.4', test: '8.4.1' }],
  // 8.5 Titre de page
  'document-title': [{ criterion: '8.5', test: '8.5.1' }],
  // 8.8 Changements de langue valides
  'valid-lang': [{ criterion: '8.8', test: '8.8.1' }],
  // 9.1 Titres (best-practice ; p-as-heading expérimentale)
  'heading-order': [{ criterion: '9.1' }],
  'empty-heading': [{ criterion: '9.1' }],
  'page-has-heading-one': [{ criterion: '9.1' }],
  'p-as-heading': [{ criterion: '9.1', test: '9.1.3' }],
  // 9.2 Structure du document (best-practice)
  'landmark-one-main': [{ criterion: '9.2' }],
  region: [{ criterion: '9.2', test: '9.2.1' }],
  'landmark-banner-is-top-level': [{ criterion: '9.2', test: '9.2.1' }],
  'landmark-contentinfo-is-top-level': [{ criterion: '9.2', test: '9.2.1' }],
  'landmark-main-is-top-level': [{ criterion: '9.2', test: '9.2.1' }],
  'landmark-no-duplicate-banner': [{ criterion: '9.2', test: '9.2.1' }],
  'landmark-no-duplicate-contentinfo': [{ criterion: '9.2', test: '9.2.1' }],
  'landmark-no-duplicate-main': [{ criterion: '9.2', test: '9.2.1' }],
  'landmark-unique': [{ criterion: '9.2', test: '9.2.1' }],
  // 9.3 Listes (Deque y range aussi les rôles ARIA parent / enfant)
  list: [{ criterion: '9.3', test: '9.3.1' }],
  listitem: [{ criterion: '9.3', test: '9.3.1' }],
  'aria-required-children': [{ criterion: '9.3', test: '9.3.1' }],
  'aria-required-parent': [{ criterion: '9.3', test: '9.3.1' }],
  'definition-list': [{ criterion: '9.3', test: '9.3.3' }],
  dlitem: [{ criterion: '9.3', test: '9.3.3' }],
  // 10.4 Zoom à 200 % (meta-viewport-large : best-practice)
  'meta-viewport': [{ criterion: '10.4', test: '10.4.2' }],
  'meta-viewport-large': [{ criterion: '10.4' }],
  // 10.6 Liens dans un bloc de texte : visibles
  'link-in-text-block': [{ criterion: '10.6', test: '10.6.1' }],
  // 10.8 Contenus cachés ignorés par les technologies d'assistance
  'aria-hidden-body': [{ criterion: '10.8', test: '10.8.1' }],
  'aria-hidden-focus': [{ criterion: '10.8', test: '10.8.1' }],
  // 10.12 Espacements du texte redéfinissables
  'avoid-inline-spacing': [{ criterion: '10.12', test: '10.12.1' }],
  // 11.1 Champs de formulaire : étiquette
  label: [{ criterion: '11.1', test: '11.1.1' }],
  'select-name': [{ criterion: '11.1', test: '11.1.1' }],
  'aria-input-field-name': [{ criterion: '11.1', test: '11.1.1' }],
  'aria-meter-name': [{ criterion: '11.1', test: '11.1.1' }],
  'aria-progressbar-name': [{ criterion: '11.1', test: '11.1.1' }],
  // 11.2 Étiquettes pertinentes (indicatif : plusieurs étiquettes pour un champ)
  'form-field-multiple-labels': [{ criterion: '11.2', test: '11.2.1', indicative: true }],
  // 11.9 Boutons : intitulé
  'button-name': [{ criterion: '11.9', test: '11.9.1' }],
  'input-button-name': [{ criterion: '11.9', test: '11.9.1' }],
  'aria-command-name': [{ criterion: '11.9', test: '11.9.1' }],
  // 11.13 Finalité des champs (autocomplete)
  'autocomplete-valid': [{ criterion: '11.13', test: '11.13.1' }],
  // 12.7 Lien d'évitement ou d'accès rapide
  bypass: [{ criterion: '12.7', test: '12.7.1' }],
  'skip-link': [{ criterion: '12.7', test: '12.7.1' }],
  // 12.8 Ordre de tabulation (best-practice ; focus-order-semantics expérimentale)
  tabindex: [{ criterion: '12.8' }],
  'focus-order-semantics': [{ criterion: '12.8', test: '12.8.1' }],
  // 13.1 Limite de temps (rafraîchissement automatique)
  'meta-refresh': [{ criterion: '13.1', test: '13.1.2' }],
  // 13.8 Contenu en mouvement ou clignotant
  blink: [{ criterion: '13.8', test: '13.8.1' }],
  marquee: [{ criterion: '13.8', test: '13.8.1' }],
  // 13.9 Orientation (expérimentale ; indicatif : ne lit que les feuilles de style accessibles)
  'css-orientation-lock': [{ criterion: '13.9', test: '13.9.1', indicative: true }],
};

/**
 * Désaccords assumés avec l'étiquette `RGAA-x.y.z` d'axe-core : règle → raison.
 * Vide : la table reprend toutes les étiquettes d'axe pour les règles qu'elle rattache.
 */
export const AXE_RGAA_TAG_EXCEPTIONS: Readonly<Record<string, string>> = {};

/** Règles écartées, désactivées à l'exécution : règle → raison. */
export const AXE_IGNORED_RULES: Readonly<Record<string, string>> = {
  'aria-roledescription': 'Dépréciée par Deque.',
  'audio-caption': 'Dépréciée par Deque.',
  'duplicate-id': 'Dépréciée par Deque.',
  'duplicate-id-active': 'Dépréciée par Deque.',
  'landmark-complementary-is-top-level': 'Dépréciée par Deque.',
  'color-contrast-enhanced': 'Niveau AAA : aucun critère RGAA ne la cite.',
  'identical-links-same-purpose': 'Niveau AAA : aucun critère RGAA ne la cite.',
  'meta-refresh-no-exceptions': 'Niveau AAA : aucun critère RGAA ne la cite.',
  'target-size': 'WCAG 2.2 (2.5.8) : le RGAA 4.1.2 repose sur WCAG 2.1.',
  'hidden-content': 'Expérimentale et informative (contenu caché à vérifier) : aucune exigence.',
  accesskeys: 'Unicité des accesskey : aucun critère RGAA.',
  'label-title-only':
    'Le RGAA accepte title comme étiquette (test 11.1.1) : la signaler créerait des faux positifs.',
};

/** Règles expérimentales (désactivées par défaut par axe) activées explicitement. Constats toujours `review`. */
export const AXE_EXPERIMENTAL_RULES: readonly string[] = [
  'css-orientation-lock',
  'focus-order-semantics',
  'p-as-heading',
  'table-fake-caption',
  'td-has-header',
];

/**
 * Règles dont un résultat « incomplete » veut dire « axe n'a pas pu regarder » : règle → message
 * de l'avertissement (suivi des sélecteurs concernés), au lieu d'un constat.
 */
export const AXE_INCOMPLETE_AS_WARNING: Readonly<Record<string, string>> = {
  'frame-tested': "Contenu d'un cadre non analysé par axe",
  'css-orientation-lock':
    "Blocage de l'orientation (13.9) non déterminé par axe, feuilles de style absentes ou illisibles",
};
