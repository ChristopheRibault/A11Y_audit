import { MAX_EXCERPT_LENGTH } from '../model/index.ts';

/** Extrait de preuve limité à `MAX_EXCERPT_LENGTH` caractères, « … » compris quand il est coupé. */
export function truncateExcerpt(text: string): string {
  return text.length <= MAX_EXCERPT_LENGTH ? text : `${text.slice(0, MAX_EXCERPT_LENGTH - 1)}…`;
}
