import { describe, expect, it } from 'vitest';
import { chooseSkipLink } from './probe.ts';
import { candidate, target } from './test-helpers.ts';

const link = (uid: number, name: string) => candidate(target(uid, `l${uid}`, name), `f${uid}`);

describe('chooseSkipLink', () => {
  it('aucun candidat : null', () => {
    expect(chooseSkipLink([])).toBeNull();
  });

  it('un seul candidat : lui, même sans mot-clé', () => {
    expect(chooseSkipLink([link(0, 'Aller au pied de page')])).toBe(0);
  });

  it('le premier dont le nom évoque le contenu, avant un « Menu » placé en tête', () => {
    expect(chooseSkipLink([link(0, 'Menu'), link(1, 'Contenu'), link(2, 'Recherche')])).toBe(1);
  });

  it.each([
    'Aller au contenu',
    'Skip to main content',
    'Accès au CONTENU',
    'Contenu principal',
    'Main',
  ])('mot-clé reconnu, sans tenir compte de la casse : « %s »', (name) => {
    expect(chooseSkipLink([link(0, 'Menu'), link(1, name)])).toBe(1);
  });

  it('plusieurs liens évoquent le contenu : le premier', () => {
    expect(chooseSkipLink([link(0, 'Menu'), link(1, 'Contenu'), link(2, 'Aller au contenu')])).toBe(
      1,
    );
  });

  it('aucun mot-clé : le premier', () => {
    expect(chooseSkipLink([link(0, 'Menu'), link(1, 'Recherche')])).toBe(0);
  });
});
