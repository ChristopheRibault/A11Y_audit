import type { CriterionId, TestId } from '../../../model/index.ts';

/** Règle axe-core → critères RGAA (et test, quand il est connu). Une règle peut viser plusieurs critères. */
export type AxeRuleMapping = Readonly<
  Record<string, readonly { criterion: CriterionId; test?: TestId }[]>
>;

/**
 * Correspondance des règles axe-core 4.14.1 rattachées à ce jour (étape 1.3 ; complétée en 1.6).
 * Le test RGAA vient de l'étiquette `RGAA-x.y.z` posée par Deque sur la règle ; les règles
 * `best-practice` sans étiquette sont rattachées sans test. Toute règle absente produit des constats `?`.
 */
export const AXE_RULE_CRITERIA: AxeRuleMapping = {
  // 1.1 Images porteuses d'information : alternative textuelle
  'image-alt': [{ criterion: '1.1', test: '1.1.1' }],
  'role-img-alt': [{ criterion: '1.1', test: '1.1.1' }],
  'area-alt': [{ criterion: '1.1', test: '1.1.2' }],
  'input-image-alt': [{ criterion: '1.1', test: '1.1.3' }],
  'svg-img-alt': [{ criterion: '1.1', test: '1.1.5' }],
  'object-alt': [{ criterion: '1.1', test: '1.1.6' }],
  // 2.1 Cadres : titre
  'frame-title': [{ criterion: '2.1', test: '2.1.1' }],
  // 3.2 Contraste du texte
  'color-contrast': [{ criterion: '3.2', test: '3.2.1' }],
  // 4.3 Médias temporels synchronisés : sous-titres
  'video-caption': [{ criterion: '4.3', test: '4.3.1' }],
  // 6.2 Liens : intitulé
  'link-name': [{ criterion: '6.2', test: '6.2.1' }],
  // 7.1 Scripts : compatibilité avec les technologies d'assistance
  'aria-allowed-attr': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-required-attr': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-roles': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-valid-attr': [{ criterion: '7.1', test: '7.1.1' }],
  'aria-valid-attr-value': [{ criterion: '7.1', test: '7.1.1' }],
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
  // 9.1 Titres (best-practice)
  'heading-order': [{ criterion: '9.1' }],
  'empty-heading': [{ criterion: '9.1' }],
  'page-has-heading-one': [{ criterion: '9.1' }],
  // 9.2 Structure du document (best-practice)
  'landmark-one-main': [{ criterion: '9.2' }],
  region: [{ criterion: '9.2', test: '9.2.1' }],
  // 10.8 Contenus cachés ignorés par les technologies d'assistance
  'aria-hidden-focus': [{ criterion: '10.8', test: '10.8.1' }],
  // 11.1 Champs de formulaire : étiquette
  label: [{ criterion: '11.1', test: '11.1.1' }],
  'select-name': [{ criterion: '11.1', test: '11.1.1' }],
  // 11.9 Boutons : intitulé
  'button-name': [{ criterion: '11.9', test: '11.9.1' }],
  'input-button-name': [{ criterion: '11.9', test: '11.9.1' }],
  // 11.13 Finalité des champs (autocomplete)
  'autocomplete-valid': [{ criterion: '11.13', test: '11.13.1' }],
  // 12.7 Lien d'évitement ou d'accès rapide
  bypass: [{ criterion: '12.7', test: '12.7.1' }],
  'skip-link': [{ criterion: '12.7', test: '12.7.1' }],
  // 12.8 Ordre de tabulation (best-practice)
  tabindex: [{ criterion: '12.8' }],
};

/**
 * Désaccords assumés avec l'étiquette `RGAA-x.y.z` d'axe-core : règle → raison.
 * Vide : la table reprend toutes les étiquettes d'axe pour les règles qu'elle rattache.
 */
export const AXE_RGAA_TAG_EXCEPTIONS: Readonly<Record<string, string>> = {};
