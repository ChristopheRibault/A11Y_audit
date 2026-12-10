import { fileURLToPath } from 'node:url';
import { runtimeImports } from '@a11y-auditor/core/testing/unit';
import { describe, expect, it } from 'vitest';

/** Next, React et les paquets lourds du moteur : la couche de services s'en passe (spec 5.1, §4). */
const FORBIDDEN = [
  'next',
  'react',
  'react-dom',
  'playwright',
  'axe-core',
  'vnu-jar',
  '@anthropic-ai',
];

describe('couche de services indépendante de Next (spec 5.1, §4)', () => {
  it('services/index.ts ne charge ni Next, ni React, ni le moteur lourd', async () => {
    const urls = await runtimeImports(fileURLToPath(new URL('./index.ts', import.meta.url)));
    expect(urls.some((url) => url.endsWith('/services/audits.ts'))).toBe(true);
    expect(urls.some((url) => url.includes('/store/sqlite-repository.ts'))).toBe(true);
    const forbidden = urls.filter((url) =>
      FORBIDDEN.some((name) => url.includes(`/node_modules/${name}/`)),
    );
    expect(forbidden).toEqual([]);
  }, 60_000);
});
