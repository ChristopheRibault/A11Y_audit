import type { PageSnapshot } from '../../../collect/index.ts';
import type { DetectorResult, Finding, Level } from '../../../model/index.ts';
import { truncateExcerpt } from '../../excerpt.ts';

/** Message du Nu Html Checker (`--format json`). */
export interface NuMessage {
  type: 'error' | 'info' | 'non-document-error';
  subType?: string;
  message: string;
  extract?: string;
  firstLine?: number;
  lastLine?: number;
  firstColumn?: number;
  lastColumn?: number;
  hiliteStart?: number;
  hiliteLength?: number;
}

/** Sortie JSON du Nu Html Checker. */
export interface NuRawResults {
  version?: string;
  messages: NuMessage[];
}

export interface NuConvertOptions {
  /** Doctype de la page (instantané) : hors HTML5, les erreurs sont à confirmer. */
  doctype: PageSnapshot['doctype'];
  /** Constats au plus. */
  maxFindings: number;
  /** Version attendue du validateur (celle du paquet `vnu-jar`). */
  expectedVersion: string;
}

export const NU_HTML_DETECTOR_ID = 'nu-html';

export const LEGACY_DOCTYPE_WARNING =
  'Validation selon HTML (norme actuelle), pas selon le doctype déclaré : erreurs à confirmer.';

export const MISSING_DOCTYPE_WARNING =
  'Page sans doctype : validation selon HTML (norme actuelle), erreurs à confirmer.';

/** Doctype HTML5 : `<!DOCTYPE html>`, éventuellement avec `about:legacy-compat`. */
function isHtml5(doctype: PageSnapshot['doctype']): boolean {
  return (
    doctype !== null &&
    doctype.name.toLowerCase() === 'html' &&
    doctype.publicId === '' &&
    (doctype.systemId === '' || doctype.systemId === 'about:legacy-compat')
  );
}

/**
 * Erreur retenue pour le 8.2 : ni CSS (le critère porte sur le HTML), ni doctype (relève du 8.1,
 * traité par `html-checks`). Les `info` (dont les avertissements) sont écartés.
 */
function isRetained(message: NuMessage): boolean {
  return (
    message.type === 'error' &&
    !message.message.startsWith('CSS:') &&
    !/doctype/i.test(message.message)
  );
}

/** Position dans le DOM rendu (pas dans la source brute). */
function positionLabel({ firstLine, lastLine, firstColumn, lastColumn }: NuMessage): string {
  if (lastLine === undefined) return 'DOM rendu';
  if (firstLine !== undefined && firstLine !== lastLine) {
    return `DOM rendu, lignes ${firstLine} à ${lastLine}`;
  }
  if (firstColumn !== undefined && lastColumn !== undefined) {
    return `DOM rendu, ligne ${lastLine}, colonnes ${firstColumn} à ${lastColumn}`;
  }
  return `DOM rendu, ligne ${lastLine}`;
}

function toFinding(message: NuMessage, level: Level): Finding {
  const extract =
    message.extract === undefined || message.extract === '' ? message.message : message.extract;
  return {
    criterion: '8.2',
    test: '8.2.1',
    detector: NU_HTML_DETECTOR_ID,
    ruleId: 'nu-html-error',
    level,
    message: `Code source invalide : ${message.message}`,
    evidence: [{ kind: 'excerpt', label: positionLabel(message), value: truncateExcerpt(extract) }],
  };
}

/**
 * Sortie du validateur → constats 8.2, dans l'ordre du validateur. Pure.
 * Constats `certain` sur une page HTML5, `review` sinon (validation selon HTML, pas selon le doctype).
 * Lève une erreur sur un `non-document-error` (le validateur n'a pas pu travailler).
 */
export function nuResultsToDetectorResult(
  raw: NuRawResults,
  options: NuConvertOptions,
): DetectorResult {
  const failure = raw.messages.find((message) => message.type === 'non-document-error');
  if (failure !== undefined) throw new Error(`Nu Html Checker : ${failure.message}`);

  const html5 = isHtml5(options.doctype);
  const retained = raw.messages.filter(isRetained);
  const findings = retained
    .slice(0, options.maxFindings)
    .map((message) => toFinding(message, html5 ? 'certain' : 'review'));

  const warnings: string[] = [];
  if (!html5 && findings.length > 0) {
    warnings.push(options.doctype === null ? MISSING_DOCTYPE_WARNING : LEGACY_DOCTYPE_WARNING);
  }
  if (retained.length > findings.length) {
    warnings.push(`${retained.length} erreurs de validation, ${findings.length} relevées.`);
  }
  const { version } = raw;
  if (version !== options.expectedVersion && !version?.startsWith(`${options.expectedVersion} `)) {
    warnings.push(
      `Version du Nu Html Checker inattendue : ${version ?? 'non indiquée'} exécutée, ${options.expectedVersion} attendue.`,
    );
  }
  return { findings, notApplicable: [], warnings };
}
