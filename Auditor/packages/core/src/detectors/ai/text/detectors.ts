import type { Page } from 'playwright-core';
import type { LlmGateway } from '../../../llm/index.ts';
import type { Detector, DetectorResult } from '../../../model/index.ts';
import { extractPageExcerpts } from '../extract/extract.ts';
import { DEFAULT_MAX_PER_FAMILY } from '../extract/select.ts';
import type { PageExcerpts, SelectOptions } from '../extract/index.ts';
import { verdictsToResult } from './convert.ts';
import { buildJudgeRequest } from './request.ts';
import { JUDGE_RESPONSE_SCHEMA } from './response.ts';
import { AI_TEXT_DETECTOR_VERSION, AI_TEXT_TASKS, type AiTextTask } from './tasks.ts';

/**
 * Délai d'une tentative auprès du fournisseur (passerelle). 40 liens avec raison et proposition
 * ont demandé 20 s sur la démo W3C : la valeur par défaut de la passerelle (30 s) était trop juste.
 */
export const AI_TEXT_ATTEMPT_TIMEOUT_MS = 90_000;

/** Délai propre des détecteurs IA : deux tentatives de 90 s, attente (10 s au plus), extraction. */
export const AI_TEXT_TIMEOUT_MS = 200_000;

export interface AiTextDetectorsOptions {
  gateway: LlmGateway;
  /** Éléments jugés par famille (défaut 40). */
  maxPerFamily?: number;
  /** Extraction des éléments (défaut `extractPageExcerpts`) ; remplaçable dans les tests. */
  extract?: (page: Page, options: SelectOptions) => Promise<PageExcerpts>;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Les quatre détecteurs IA sur le texte (1.3, 6.1, 8.6, 11.2), qui partagent une extraction par page. */
export function createAiTextDetectors(options: AiTextDetectorsOptions): Detector[] {
  const { gateway, extract = extractPageExcerpts } = options;
  const maxPerFamily = options.maxPerFamily ?? DEFAULT_MAX_PER_FAMILY;
  const extractions = new WeakMap<Page, Promise<PageExcerpts>>();

  /** Extraction de la page, faite une fois pour les quatre détecteurs ; un échec vaut pour tous. */
  const excerptsOf = (page: Page): Promise<PageExcerpts> => {
    let extraction = extractions.get(page);
    if (extraction === undefined) {
      extraction = extract(page, { maxPerFamily }).catch((error: unknown) => {
        throw new Error(`Extraction des éléments à juger impossible : ${messageOf(error)}`);
      });
      extractions.set(page, extraction);
    }
    return extraction;
  };

  const judge = async (task: AiTextTask, page: Page): Promise<DetectorResult> => {
    const excerpts = await excerptsOf(page);
    const request = buildJudgeRequest(task, excerpts);
    // Rien à juger : aucun élément, donc aucun élément non jugé (la limite ne sert pas).
    if (request === null) return verdictsToResult(task, excerpts, null);
    const answer = await gateway.ask({ ...request, schema: JUDGE_RESPONSE_SCHEMA });
    if (!answer.ok) {
      throw new Error(`Jugement IA impossible (${answer.error.kind}) : ${answer.error.message}`);
    }
    const result = verdictsToResult(task, excerpts, answer.value, { maxPerFamily });
    return { ...result, warnings: [...result.warnings, ...answer.warnings] };
  };

  return AI_TEXT_TASKS.map((task) => ({
    id: task.detectorId,
    version: `${AI_TEXT_DETECTOR_VERSION}/${gateway.provider}/${gateway.model}`,
    kind: 'ai',
    criteria: [task.criterion],
    timeoutMs: AI_TEXT_TIMEOUT_MS,
    run: (ctx) => judge(task, ctx.page),
  }));
}
