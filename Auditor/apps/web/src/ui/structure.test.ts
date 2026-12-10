import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const files = (dir: string): string[] =>
  readdirSync(fileURLToPath(new URL(dir, import.meta.url)), { recursive: true, encoding: 'utf8' });

describe('le style vit dans ui/ (spec 5.1, §6.4)', () => {
  it('aucune feuille de style sous app/', () => {
    expect(files('../app/').filter((file) => file.endsWith('.css'))).toEqual([]);
  });

  it('un module CSS par composant', () => {
    const ui = files('./');
    const components = ui.filter((file) => /^[A-Z]\w+\.tsx$/.test(file));
    expect(components.length).toBe(9);
    const missing = components.filter(
      (file) => !ui.includes(file.replace(/\.tsx$/, '.module.css')),
    );
    expect(missing).toEqual([]);
  });
});
