import type { DetectorResult, Evidence, Finding, TestId } from '../../../model/index.ts';
import { truncateExcerpt } from '../../excerpt.ts';
import { DEFAULT_MAX_PER_FAMILY } from '../extract/select.ts';
import type { Extracted, ImageExcerpt, PageExcerpts } from '../extract/index.ts';
import { PAGE_TITLE_ELEMENT_ID, pageTitleOf } from './request.ts';
import type { JudgeItem, JudgeResponse } from './response.ts';
import type { AiTextFamily, AiTextTask } from './tasks.ts';

export interface VerdictsToResultOptions {
  /** Limite d'éléments jugés par famille, citée dans le constat des éléments non jugés (défaut 40). */
  maxPerFamily?: number;
}

const MAX_REASON_LENGTH = 300;
const MAX_SUGGESTION_LENGTH = 200;
const MAX_ELEMENT_EVIDENCE = 10;
const MISSING_REASON = "Le modèle n'a rendu aucun verdict pour cet élément.";

/** Textes propres à une famille. */
interface FamilyWording {
  /** « Image » : début du message, suivi du nom entre guillemets. */
  subject: string;
  /** Message d'un élément sans nom. */
  unnamed: string;
  /** Libellé de la preuve d'extrait. */
  label: string;
  /** Verdict défavorable, dans le message. */
  notRelevant: string;
  /** Suffixe du `ruleId` du verdict défavorable. */
  notRelevantRule: string;
  /** Unité des éléments non jugés : singulier, pluriel, accord féminin. */
  unit: { one: string; many: string; feminine: boolean };
  /** Début des avertissements de l'extraction propres à la famille. */
  warningPrefix: string | null;
}

const WORDING: Record<AiTextFamily, FamilyWording> = {
  images: {
    subject: 'Image',
    unnamed: 'Image sans alternative',
    label: 'alternative',
    notRelevant: "alternative jugée non pertinente par l'IA",
    notRelevantRule: 'not-relevant',
    unit: { one: 'image', many: 'images', feminine: true },
    warningPrefix: 'Images :',
  },
  links: {
    subject: 'Lien',
    unnamed: 'Lien sans intitulé',
    label: 'intitulé',
    notRelevant: "intitulé jugé non explicite par l'IA",
    notRelevantRule: 'not-explicit',
    unit: { one: 'lien', many: 'liens', feminine: false },
    warningPrefix: 'Liens :',
  },
  fields: {
    subject: 'Champ',
    unnamed: 'Champ sans étiquette',
    label: 'étiquette',
    notRelevant: "étiquette jugée non pertinente par l'IA",
    notRelevantRule: 'not-relevant',
    unit: { one: 'champ', many: 'champs', feminine: false },
    warningPrefix: 'Champs :',
  },
  page: {
    subject: 'Titre de page',
    unnamed: 'Titre de page vide',
    label: 'titre',
    notRelevant: "titre jugé non pertinent par l'IA",
    notRelevantRule: 'not-relevant',
    unit: { one: 'titre', many: 'titres', feminine: false },
    warningPrefix: null,
  },
};

const FAMILY_WARNING_PREFIXES = Object.values(WORDING).flatMap((w) =>
  w.warningPrefix === null ? [] : [w.warningPrefix],
);

const IMAGE_TESTS: Record<ImageExcerpt['kind'], TestId> = {
  img: '1.3.1',
  'role-img': '1.3.1',
  area: '1.3.2',
  'input-image': '1.3.3',
  svg: '1.3.6',
};

/** Élément jugé, quelle que soit sa famille. */
interface JudgedUnit {
  id: string;
  name: string;
  test?: TestId;
  /** Absent pour le titre de page. */
  element?: Extracted<unknown>['element'];
}

function unitsOf(task: AiTextTask, excerpts: PageExcerpts): JudgedUnit[] {
  switch (task.family) {
    case 'page': {
      const title = pageTitleOf(excerpts);
      return title === null ? [] : [{ id: PAGE_TITLE_ELEMENT_ID, name: title, test: '8.6.1' }];
    }
    case 'images':
      return excerpts.images.map((item) => ({
        id: item.id,
        name: item.excerpt.alternative,
        test: IMAGE_TESTS[item.excerpt.kind],
        element: item.element,
      }));
    case 'links':
      return excerpts.links.map((item) => ({
        id: item.id,
        name: item.excerpt.name,
        element: item.element,
      }));
    case 'fields':
      return excerpts.fields.map((item) => ({
        id: item.id,
        name: item.excerpt.name,
        element: item.element,
      }));
  }
}

/** Premier verdict de chaque élément connu ; avertissements pour les inconnus et les doublons. */
function indexVerdicts(
  units: readonly JudgedUnit[],
  response: JudgeResponse,
  warnings: string[],
): Map<string, JudgeItem> {
  const known = new Set(units.map((u) => u.id));
  const verdicts = new Map<string, JudgeItem>();
  for (const item of response.items) {
    if (!known.has(item.id)) {
      warnings.push(`Verdict ignoré : identifiant inconnu « ${item.id} ».`);
    } else if (verdicts.has(item.id)) {
      warnings.push(`Verdict en double pour ${item.id} : seul le premier est gardé.`);
    } else {
      verdicts.set(item.id, item);
    }
  }
  return verdicts;
}

function evidenceOf(unit: JudgedUnit, label: string): Evidence[] {
  const evidence: Evidence[] = (unit.element?.selectors ?? [])
    .slice(0, MAX_ELEMENT_EVIDENCE)
    .map((selector, index) => {
      const html = index === 0 ? unit.element?.html : undefined;
      return html === undefined || html === ''
        ? { kind: 'element', selector }
        : { kind: 'element', selector, html: truncateExcerpt(html) };
    });
  if (unit.name !== '') {
    evidence.push({ kind: 'excerpt', label, value: truncateExcerpt(unit.name) });
  }
  return evidence;
}

function messageOf(unit: JudgedUnit, wording: FamilyWording, item: JudgeItem): string {
  const subject = unit.name === '' ? wording.unnamed : `${wording.subject} « ${unit.name} »`;
  const count = unit.element?.count ?? 1;
  const occurrences = count > 1 ? ` (${count} occurrences)` : '';
  const judgement =
    item.verdict === 'non_pertinent' ? wording.notRelevant : "pertinence incertaine selon l'IA";
  const reason = item.reason.trim();
  const because = reason === '' ? '' : ` Raison : ${truncateExcerpt(reason, MAX_REASON_LENGTH)}`;
  return `${subject}${occurrences} : ${judgement}.${because}`;
}

function findingOf(task: AiTextTask, unit: JudgedUnit, item: JudgeItem): Finding {
  const wording = WORDING[task.family];
  const rule = item.verdict === 'non_pertinent' ? wording.notRelevantRule : 'uncertain';
  const suggestion = item.suggestion?.trim() ?? '';
  return {
    criterion: task.criterion,
    ...(unit.test === undefined ? {} : { test: unit.test }),
    detector: task.detectorId,
    ruleId: `${task.detectorId}-${rule}`,
    level: 'ai',
    message: messageOf(unit, wording, item),
    ...(suggestion === ''
      ? {}
      : {
          recommendation: `Proposition de l'IA : « ${truncateExcerpt(suggestion, MAX_SUGGESTION_LENGTH)} »`,
        }),
    evidence: evidenceOf(unit, wording.label),
  };
}

/** Constat « à vérifier » quand une partie des éléments n'a pas été jugée (limite par page). */
function notJudgedFinding(
  task: AiTextTask,
  units: readonly JudgedUnit[],
  excerpts: PageExcerpts,
  maxPerFamily: number,
): Finding | undefined {
  if (task.family === 'page') return undefined;
  const total = excerpts.totals[task.family];
  const judged = units.reduce((sum, unit) => sum + (unit.element?.count ?? 1), 0);
  const missing = total - judged;
  if (missing <= 0) return undefined;
  const { one, many, feminine } = WORDING[task.family].unit;
  const agreement = feminine ? 'e' : '';
  const phrase =
    missing === 1
      ? `1 ${one} sur ${total} n'a pas été jugé${agreement}`
      : `${missing} ${many} sur ${total} n'ont pas été jugé${agreement}s`;
  return {
    criterion: task.criterion,
    detector: task.detectorId,
    ruleId: `${task.detectorId}-not-judged`,
    level: 'review',
    message: `${phrase} (limite de ${maxPerFamily} par page) : à vérifier.`,
    evidence: [{ kind: 'measure', name: 'éléments non jugés', value: missing }],
  };
}

/** Avertissements de l'extraction : ceux de la famille et les généraux (cadres) ; aucun pour le titre. */
function extractionWarnings(task: AiTextTask, excerpts: PageExcerpts): string[] {
  const own = WORDING[task.family].warningPrefix;
  if (own === null) return [];
  return excerpts.warnings.filter(
    (warning) =>
      warning.startsWith(own) || !FAMILY_WARNING_PREFIXES.some((p) => warning.startsWith(p)),
  );
}

/** Verdicts du modèle → constats ; `response` vaut `null` quand aucune demande n'a été faite. */
export function verdictsToResult(
  task: AiTextTask,
  excerpts: PageExcerpts,
  response: JudgeResponse | null,
  options: VerdictsToResultOptions = {},
): DetectorResult {
  const warnings = extractionWarnings(task, excerpts);
  const units = unitsOf(task, excerpts);
  if (response === null) {
    const notApplicable = task.family === 'page' && units.length === 0 ? [task.criterion] : [];
    return { findings: [], notApplicable, warnings };
  }

  const verdicts = indexVerdicts(units, response, warnings);
  const findings: Finding[] = [];
  for (const unit of units) {
    let item = verdicts.get(unit.id);
    if (item === undefined) {
      warnings.push(`Le modèle n'a rendu aucun verdict pour ${unit.id} : pertinence incertaine.`);
      item = { id: unit.id, verdict: 'incertain', reason: MISSING_REASON, suggestion: null };
    }
    if (item.verdict !== 'pertinent') findings.push(findingOf(task, unit, item));
  }
  const notJudged = notJudgedFinding(
    task,
    units,
    excerpts,
    options.maxPerFamily ?? DEFAULT_MAX_PER_FAMILY,
  );
  if (notJudged !== undefined) findings.push(notJudged);
  return { findings, notApplicable: [], warnings };
}
