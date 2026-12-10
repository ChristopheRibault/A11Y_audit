import { BREADCRUMB_NAME_PATTERN, type FormField, type NavBlock } from './features.ts';

/** Écart de position toléré, en pixels (spec 4.2 §7, §8). */
export const POSITION_TOLERANCE_PX = 16;

/** Rôle d'un bloc de navigation (spec 4.2 §5.1). `other` : moins de 3 liens, aucun autre indice. */
export type NavRole = 'skip' | 'breadcrumb' | 'footer' | 'menu' | 'other';

export function classifyNavBlock(block: NavBlock): NavRole {
  const { links } = block;
  if (links.length > 0 && links.every((link) => link.fragment)) return 'skip';
  if (BREADCRUMB_NAME_PATTERN.test(block.name)) return 'breadcrumb';
  if (block.region === 'footer') return 'footer';
  return links.length >= MIN_MENU_LINKS ? 'menu' : 'other';
}

/** Nombre de liens d'un menu, à défaut d'autre indice. */
const MIN_MENU_LINKS = 3;

/** Types d'`input` qui disent à eux seuls la fonction du champ. */
const TELLING_TYPES = new Set(['search', 'email', 'tel', 'url', 'password']);

/** Clé de fonction d'un champ (spec 4.2 §5.4, §15), ou `null` : champ ignoré pour le 11.3. */
export function functionKey(
  field: Pick<FormField, 'type' | 'name' | 'autocomplete'>,
): string | null {
  const tokens = field.autocomplete.toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (tokens.length > 0 && !(tokens.length === 1 && (tokens[0] === 'on' || tokens[0] === 'off'))) {
    return `autocomplete:${tokens.join(' ')}`;
  }
  const type = field.type.toLowerCase();
  if (TELLING_TYPES.has(type)) return `type:${type}`;
  const name = field.name
    .toLowerCase()
    .replaceAll(/\[[^\]]*\]/g, '')
    .replace(/\d+$/, '')
    .trim();
  return name === '' ? null : `name:${name}`;
}

/** Étiquette comparable (spec 4.2 §9) : casse, espaces, astérisques, mentions obligatoires, ponctuation finale. */
export function normalizeLabel(label: string): string {
  return label
    .toLowerCase()
    .replaceAll('*', ' ')
    .replaceAll(/\(\s*(?:obligatoire|requis)\s*\)|\bobligatoire\b/g, ' ')
    .replaceAll(/\s+/g, ' ')
    .trim()
    .replace(/[\s:.]+$/, '');
}

/** Indice de Jaccard des adresses des liens de deux blocs ; 0 si les deux sont vides. */
export function linkOverlap(a: NavBlock, b: NavBlock): number {
  const left = new Set(a.links.map((link) => link.href));
  const right = new Set(b.links.map((link) => link.href));
  const union = new Set([...left, ...right]);
  if (union.size === 0) return 0;
  const common = [...left].filter((href) => right.has(href)).length;
  return common / union.size;
}
