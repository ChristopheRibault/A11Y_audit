import { describe, expect, it } from 'vitest';
import cases from './__fixtures__/navigation-errors.json' with { type: 'json' };
import { classifyNavigationError, type CollectError } from './index.ts';

describe('classifyNavigationError (messages du navigateur enregistrés)', () => {
  it.each(cases)('$case → $kind', ({ message, kind }) => {
    const error = classifyNavigationError(message);
    expect(error.kind).toBe(kind);
  });

  it.each(cases)('$case : conserve le message brut en detail', ({ message }) => {
    expect(classifyNavigationError(message).detail).toBe(message);
  });

  it.each(cases)('$case : message en français, non vide, sans le texte brut', ({ message }) => {
    const error = classifyNavigationError(message);
    expect(error.message.length).toBeGreaterThan(0);
    expect(error.message).not.toContain('page.goto');
  });

  it('ne renseigne pas de statut HTTP', () => {
    const error: CollectError = classifyNavigationError('page.goto: Timeout 500ms exceeded.');
    expect(error.status).toBeUndefined();
  });
});
