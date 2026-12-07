import { describe, expect, it } from 'vitest';
import pkg from '../package.json' with { type: 'json' };
import { engine } from './index.ts';

describe('engine', () => {
  it('porte le nom du paquet core', () => {
    expect(engine.name).toBe('@a11y-auditor/core');
  });

  it('porte la version déclarée dans package.json', () => {
    expect(engine.version).toBe(pkg.version);
  });
});
