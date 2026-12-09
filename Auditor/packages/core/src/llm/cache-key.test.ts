import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { llmCacheKey, type LlmCacheKeyParts } from './cache-key.ts';

const PARTS: LlmCacheKeyParts = {
  client: 'anthropic|claude-opus-5-5|effort=low',
  system: 'Consigne',
  user: 'Extraits',
  jsonSchema: { type: 'object', properties: { a: { type: 'string' } } },
  maxOutputTokens: 4000,
};

describe('llmCacheKey', () => {
  it('empreinte SHA-256 en hexadécimal minuscule (64 caractères)', () => {
    expect(llmCacheKey(PARTS)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('forme canonique figée : clés triées à toute profondeur, sans espace, version 1', () => {
    const canonical =
      '{"client":"anthropic|claude-opus-5-5|effort=low",' +
      '"jsonSchema":{"properties":{"a":{"type":"string"}},"type":"object"},' +
      '"maxOutputTokens":4000,"system":"Consigne","user":"Extraits","v":1}';
    expect(llmCacheKey(PARTS)).toBe(createHash('sha256').update(canonical).digest('hex'));
  });

  it('forme canonique figée : tableaux en tableaux, dans leur ordre', () => {
    const jsonSchema = { required: ['b', 'a'], type: 'object' };
    const canonical =
      '{"client":"c","jsonSchema":{"required":["b","a"],"type":"object"},' +
      '"maxOutputTokens":1,"system":"s","user":"u","v":1}';
    expect(
      llmCacheKey({ client: 'c', system: 's', user: 'u', jsonSchema, maxOutputTokens: 1 }),
    ).toBe(createHash('sha256').update(canonical).digest('hex'));
  });

  it('même demande : même clé', () => {
    expect(llmCacheKey({ ...PARTS })).toBe(llmCacheKey(PARTS));
  });

  it('ordre des propriétés du schéma indifférent', () => {
    const reordered = { properties: { a: { type: 'string' } }, type: 'object' };
    expect(llmCacheKey({ ...PARTS, jsonSchema: reordered })).toBe(llmCacheKey(PARTS));
  });

  it('ordre des tableaux conservé', () => {
    const ab = llmCacheKey({ ...PARTS, jsonSchema: { required: ['a', 'b'] } });
    const ba = llmCacheKey({ ...PARTS, jsonSchema: { required: ['b', 'a'] } });
    expect(ab).not.toBe(ba);
  });

  it.each<[string, Partial<LlmCacheKeyParts>]>([
    ['client', { client: 'anthropic|claude-opus-5-5|effort=medium' }],
    ['system', { system: 'Consigne modifiée' }],
    ['user', { user: 'Autres extraits' }],
    ['jsonSchema', { jsonSchema: { type: 'object', properties: { b: { type: 'string' } } } }],
    ['maxOutputTokens', { maxOutputTokens: 800 }],
  ])('%s différent : autre clé', (_part, change) => {
    expect(llmCacheKey({ ...PARTS, ...change })).not.toBe(llmCacheKey(PARTS));
  });
});
