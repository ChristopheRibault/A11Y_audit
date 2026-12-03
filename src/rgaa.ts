import type { ManualItem } from './types.js';

/**
 * Critères RGAA 4.1 couverts par ce POC (intitulés abrégés).
 * ATTENTION : à valider critère par critère avec le référentiel officiel
 * (https://accessibilite.numerique.gouv.fr/methode/criteres-et-tests/).
 */
export const CRITERIA: Record<string, string> = {
  '1.1': 'Chaque image porteuse d’information a-t-elle une alternative textuelle ?',
  '1.3': 'Pour chaque image porteuse d’information ayant une alternative textuelle, cette alternative est-elle pertinente ?',
  '2.1': 'Chaque cadre a-t-il un titre de cadre ?',
  '3.2': 'Le contraste entre la couleur du texte et son arrière-plan est-il suffisamment élevé ?',
  '4.3': 'Chaque média temporel synchronisé pré-enregistré a-t-il, si nécessaire, des sous-titres synchronisés ?',
  '6.1': 'Chaque lien est-il explicite ?',
  '6.2': 'Chaque lien a-t-il un intitulé ?',
  '7.1': 'Chaque script est-il, si nécessaire, compatible avec les technologies d’assistance ?',
  '8.1': 'Chaque page web est-elle définie par un type de document ?',
  '8.2': 'Le code source généré est-il valide selon le type de document spécifié ?',
  '8.3': 'La langue par défaut est-elle présente ?',
  '8.4': 'Le code de langue par défaut est-il pertinent ?',
  '8.5': 'Chaque page web a-t-elle un titre de page ?',
  '8.6': 'Pour chaque page ayant un titre, ce titre est-il pertinent ?',
  '8.8': 'Le code de langue de chaque changement de langue est-il valide et pertinent ?',
  '9.1': 'L’information est-elle structurée par l’utilisation appropriée de titres ?',
  '9.2': 'La structure du document est-elle cohérente ?',
  '11.1': 'Chaque champ de formulaire a-t-il une étiquette ?',
  '11.2': 'Chaque étiquette associée à un champ de formulaire est-elle pertinente ?',
  '11.9': 'L’intitulé de chaque bouton est-il pertinent ?',
  '11.13': 'La finalité d’un champ de saisie peut-elle être déduite pour faciliter le remplissage automatique ?',
  '12.7': 'Un lien d’évitement ou d’accès rapide à la zone de contenu principal est-il présent ?',
};

/**
 * Correspondance règle axe-core -> critère RGAA.
 * Ce n'est PAS une relation 1-pour-1 : à affiner. Toute règle absente de cette table
 * remonte avec le critère "?" pour qu'on sache qu'il reste à la rattacher.
 */
export const AXE_TO_RGAA: Record<string, string> = {
  'image-alt': '1.1',
  'input-image-alt': '1.1',
  'role-img-alt': '1.1',
  'svg-img-alt': '1.1',
  'area-alt': '1.1',
  'object-alt': '1.1',
  'frame-title': '2.1',
  'color-contrast': '3.2',
  'video-caption': '4.3',
  'link-name': '6.2',
  'aria-valid-attr': '7.1',
  'aria-valid-attr-value': '7.1',
  'aria-required-attr': '7.1',
  'aria-allowed-attr': '7.1',
  'aria-roles': '7.1',
  'aria-hidden-focus': '7.1',
  'duplicate-id': '8.2',
  'duplicate-id-aria': '8.2',
  'html-has-lang': '8.3',
  'html-lang-valid': '8.4',
  'html-xml-lang-mismatch': '8.4',
  'document-title': '8.5',
  'valid-lang': '8.8',
  'heading-order': '9.1',
  'empty-heading': '9.1',
  'page-has-heading-one': '9.1',
  'landmark-one-main': '9.2',
  region: '9.2',
  label: '11.1',
  'select-name': '11.1',
  'button-name': '11.9',
  'input-button-name': '11.9',
  'autocomplete-valid': '11.13',
  bypass: '12.7',
  'skip-link': '12.7',
};

/** Critères qu'aucun outil de ce POC ne vérifie : toujours à tester à la main. */
export const MANUAL_CHECKLIST: ManualItem[] = [
  { criterion: '3.1', title: 'Information non donnée uniquement par la couleur', hint: 'Regarder la page en niveaux de gris.' },
  { criterion: '4.1', title: 'Médias temporels : transcription ou audiodescription', hint: 'Vérifier chaque vidéo / audio.' },
  { criterion: '7.3', title: 'Scripts contrôlables au clavier', hint: 'Parcourir menus, modales, carrousels au clavier seul.' },
  { criterion: '10.4', title: 'Texte lisible à 200 % de zoom', hint: 'Zoom texte 200 %, vérifier qu’il n’y a ni perte ni chevauchement.' },
  { criterion: '10.7', title: 'Focus visible', hint: 'Tabuler : chaque élément focalisé doit être clairement repérable.' },
  { criterion: '10.11', title: 'Contenu sans défilement horizontal à 320 px', hint: 'Réduire la fenêtre à 320 px de large.' },
  { criterion: '12.8', title: 'Ordre de tabulation cohérent', hint: 'Tabuler et comparer à l’ordre visuel et logique.' },
];

export function criterionSort(a: string, b: string): number {
  if (a === '?') return 1;
  if (b === '?') return -1;
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  return pa[0] - pb[0] || pa[1] - pb[1];
}
