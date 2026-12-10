import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Jetons de couleur de `tokens.css` : `--color-…: #rrggbb;`. */
const css = readFileSync(new URL('./tokens.css', import.meta.url), 'utf8');
const declarations = [...css.matchAll(/(--color-[a-z0-9-]+)\s*:\s*([^;]+);/g)].map(
  ([, name, value]) => [name ?? '', (value ?? '').trim()] as const,
);
const colors = new Map(declarations);

const STATUSES = ['non-conforme', 'a-verifier', 'aucun-probleme', 'non-applicable', 'non-evalue'];

/** Paires exigées (spec 5.1, §6.4) : [premier plan, fond, contraste minimal]. */
const PAIRS: readonly (readonly [string, string, number])[] = [
  ['--color-text', '--color-bg', 4.5],
  ['--color-text-muted', '--color-bg', 4.5],
  ['--color-link', '--color-bg', 4.5],
  ['--color-header-text', '--color-header-bg', 4.5],
  ['--color-notice-text', '--color-notice-bg', 4.5],
  ['--color-link', '--color-notice-bg', 4.5],
  ...STATUSES.map((s) => [`--color-status-${s}-text`, `--color-status-${s}-bg`, 4.5] as const),
  ['--color-focus', '--color-bg', 3],
  ['--color-focus', '--color-header-bg', 3],
  ['--color-focus', '--color-notice-bg', 3],
  ['--color-border', '--color-bg', 3],
];

/** Luminance relative (WCAG 2). */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe('jetons de couleur (spec 5.1, §6.4)', () => {
  it('le calcul de contraste suit WCAG (témoins)', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#ffffff')).toBeGreaterThan(4.5);
    expect(contrast('#777777', '#ffffff')).toBeLessThan(4.5);
  });

  it('couleurs en #rrggbb, déclarées une seule fois', () => {
    expect(declarations.length).toBeGreaterThan(0);
    for (const [name, value] of declarations) expect(value, name).toMatch(/^#[0-9a-f]{6}$/);
    expect(colors.size).toBe(declarations.length);
  });

  it.each(PAIRS)('%s sur %s : au moins %d:1', (fg, bg, min) => {
    const front = colors.get(fg);
    const back = colors.get(bg);
    expect(front, `${fg} absent`).toBeDefined();
    expect(back, `${bg} absent`).toBeDefined();
    expect(contrast(front ?? '', back ?? '')).toBeGreaterThanOrEqual(min);
  });

  it('chaque couleur déclarée appartient à une paire vérifiée', () => {
    const paired = new Set(PAIRS.flatMap(([fg, bg]) => [fg, bg]));
    expect([...colors.keys()].filter((name) => !paired.has(name))).toEqual([]);
  });

  it('couches dans l’ordre reset, tokens, base, components', () => {
    expect(css).toMatch(/@layer reset, tokens, base, components;/);
  });
});
