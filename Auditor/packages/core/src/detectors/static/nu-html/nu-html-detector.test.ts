import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createNuHtmlDetector } from './nu-html-detector.ts';
import { VNU_JAR_PATH, VNU_VERSION } from './run-nu-html.ts';

const require = createRequire(import.meta.url);
const vnuPackage = require('vnu-jar/package.json') as { version: string };

describe('createNuHtmlDetector', () => {
  it('identité : id nu-html, statique, version du paquet vnu-jar installé', () => {
    expect(createNuHtmlDetector()).toMatchObject({
      id: 'nu-html',
      kind: 'static',
      version: '26.11.28',
    });
    expect(createNuHtmlDetector().version).toBe(vnuPackage.version);
  });

  it('couverture : 8.2', () => {
    expect(createNuHtmlDetector().criteria).toEqual(['8.2']);
  });
});

describe('paquet vnu-jar', () => {
  it('VNU_VERSION est la version du paquet installé', () => {
    expect(VNU_VERSION).toBe(vnuPackage.version);
  });

  it('VNU_JAR_PATH désigne le fichier vnu.jar du paquet', () => {
    expect(VNU_JAR_PATH).toMatch(/vnu-jar[/\\]build[/\\]dist[/\\]vnu\.jar$/);
    expect(existsSync(VNU_JAR_PATH)).toBe(true);
  });
});
