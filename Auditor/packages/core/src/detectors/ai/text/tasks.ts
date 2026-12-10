import type { CriterionId } from '../../../model/index.ts';
import { loadRgaaReferential } from '../../../referential/index.ts';

/** Famille d'extraits jugée : une famille de la 3.3, ou le contexte de page (titre). */
export type AiTextFamily = 'images' | 'links' | 'fields' | 'page';

/** Ce qu'un détecteur IA fait juger : critère, famille d'extraits, consigne propre. */
export interface AiTextTask {
  detectorId: 'ai-image-alt' | 'ai-link' | 'ai-page-title' | 'ai-field-label';
  criterion: CriterionId;
  family: AiTextFamily;
  /** Intitulé officiel du critère (référentiel), Markdown retiré. */
  criterionTitle: string;
  /** Points d'attention propres au critère. */
  guide: string;
}

/** Version des consignes : change quand une consigne change. */
export const AI_TEXT_DETECTOR_VERSION = '1.1.0';

/** Liens Markdown du référentiel (`[texte](#ancre)`) remplacés par leur texte. */
function officialTitle(criterion: CriterionId): string {
  const { title } = loadRgaaReferential('4.1.2').get(criterion);
  // Les crochets n'apparaissent que dans ces liens : on retire l'ancre, puis les crochets ouvrants.
  return title.replaceAll(/\]\(#[\w-]*\)/g, '').replaceAll('[', '');
}

const IMAGE_GUIDE = [
  "L'alternative transmet-elle l'information de l'image dans son contexte ? Tu ne vois pas l'image : juge d'après l'alternative, le nom de fichier, le texte voisin, la légende et le lien qui contient l'image.",
  'Signes défavorables : nom de fichier, mot générique seul (« image », « photo », « logo »), répétition du texte voisin ou de la légende, image-lien dont l’alternative décrit seulement l’image sans nommer la destination.',
  'Une image-lien dont l’alternative nomme la destination (site, organisation, page) est acceptable, même avec le mot « logo » (« Logo de la Mairie » vers l’accueil de la mairie).',
  'Sans indice suffisant : `incertain`.',
].join('\n');

const LINK_GUIDE = [
  "L'intitulé, seul ou avec son contexte (texte du bloc, titre de section, en-têtes de cellule, titre de la page), permet-il de comprendre la destination du lien ?",
  'Signes défavorables : « cliquez ici », « en savoir plus », « lire la suite », adresse brute comme intitulé, intitulé identique pour des destinations différentes dans la liste.',
  'Un intitulé qui nomme la destination (site, organisation, page) est explicite, même avec le mot « logo » (lien-image « W3C logo » vers le site du W3C).',
].join('\n');

const PAGE_TITLE_GUIDE = [
  "Le titre décrit-il le contenu de la page et la distingue-t-il des autres pages du site ? Compare-le au plan des titres, à l'adresse et au nom du site.",
  'Signes défavorables : titre générique (« Accueil », « Sans titre »), nom du site seul sur une page intérieure.',
].join('\n');

const FIELD_GUIDE = [
  "L'étiquette permet-elle de connaître la fonction exacte du champ ? Tiens compte du type de champ, du groupe, de la description, du formulaire et du titre de section.",
  'Signes défavorables : étiquette générique (« Champ 1 »), étiquette qui ne correspond pas au type de champ, étiquette visible et nom accessible contradictoires.',
].join('\n');

export const AI_TEXT_TASKS: readonly AiTextTask[] = [
  {
    detectorId: 'ai-image-alt',
    criterion: '1.3',
    family: 'images',
    criterionTitle: officialTitle('1.3'),
    guide: IMAGE_GUIDE,
  },
  {
    detectorId: 'ai-link',
    criterion: '6.1',
    family: 'links',
    criterionTitle: officialTitle('6.1'),
    guide: LINK_GUIDE,
  },
  {
    detectorId: 'ai-page-title',
    criterion: '8.6',
    family: 'page',
    criterionTitle: officialTitle('8.6'),
    guide: PAGE_TITLE_GUIDE,
  },
  {
    detectorId: 'ai-field-label',
    criterion: '11.2',
    family: 'fields',
    criterionTitle: officialTitle('11.2'),
    guide: FIELD_GUIDE,
  },
];
