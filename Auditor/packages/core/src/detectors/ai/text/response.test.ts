import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { JUDGE_RESPONSE_SCHEMA } from './response.ts';

const item = { id: 'lnk-1', verdict: 'non_pertinent', reason: 'Trop vague.', suggestion: 'Voir' };

describe('JUDGE_RESPONSE_SCHEMA', () => {
  it('accepte des verdicts complets, proposition nulle comprise', () => {
    const response = {
      items: [
        item,
        { id: 'lnk-2', verdict: 'pertinent', reason: 'Clair.', suggestion: null },
        { id: 'lnk-3', verdict: 'incertain', reason: 'Contexte absent.', suggestion: null },
      ],
    };
    expect(JUDGE_RESPONSE_SCHEMA.parse(response)).toEqual(response);
  });

  it('accepte une liste vide', () => {
    expect(JUDGE_RESPONSE_SCHEMA.parse({ items: [] })).toEqual({ items: [] });
  });

  it.each([
    ['verdict inconnu', { ...item, verdict: 'conforme' }],
    ['raison absente', { id: 'lnk-1', verdict: 'pertinent', suggestion: null }],
    ['proposition absente', { id: 'lnk-1', verdict: 'pertinent', reason: 'Clair.' }],
    ['identifiant numérique', { ...item, id: 1 }],
  ])('refuse : %s', (_, bad) => {
    expect(JUDGE_RESPONSE_SCHEMA.safeParse({ items: [bad] }).success).toBe(false);
  });

  it('schéma JSON envoyé au fournisseur : objet, items obligatoire, quatre champs obligatoires', () => {
    const json = z.toJSONSchema(JUDGE_RESPONSE_SCHEMA) as unknown as {
      type: string;
      required: string[];
      properties: { items: { items: { required: string[] } } };
    };
    expect(json.type).toBe('object');
    expect(json.required).toEqual(['items']);
    expect(json.properties.items.items.required).toEqual(['id', 'verdict', 'reason', 'suggestion']);
  });
});
