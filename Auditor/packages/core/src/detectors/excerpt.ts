import { MAX_EXCERPT_LENGTH } from '../model/index.ts';

/** Extrait limité à `maxLength` caractères (défaut `MAX_EXCERPT_LENGTH`), « … » compris quand il est coupé. */
export function truncateExcerpt(text: string, maxLength: number = MAX_EXCERPT_LENGTH): string {
  return text.length <= maxLength ? text : `${text.slice(0, maxLength - 1)}…`;
}
