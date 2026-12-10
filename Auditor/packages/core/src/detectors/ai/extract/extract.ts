import type { Page } from 'playwright-core';
import { collectExcerpts } from './collect.ts';
import { selectExcerpts } from './select.ts';
import type { PageExcerpts, SelectOptions } from './types.ts';

/** Extraits des éléments à juger (spec 3.3) : relevé dans la page, puis sélection. */
export async function extractPageExcerpts(
  page: Page,
  options: SelectOptions = {},
): Promise<PageExcerpts> {
  return selectExcerpts(await collectExcerpts(page), options);
}
