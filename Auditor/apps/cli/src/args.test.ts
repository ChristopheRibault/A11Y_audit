import { describe, expect, it } from 'vitest';
import { parseCliArgs } from './args.ts';

describe('parseCliArgs', () => {
  it('une URL seule : audit, résumé texte', () => {
    expect(parseCliArgs(['https://exemple.fr/'])).toEqual({
      kind: 'audit',
      url: 'https://exemple.fr/',
      json: false,
    });
  });

  it.each([[['--json', 'https://exemple.fr/']], [['https://exemple.fr/', '--json']]])(
    '--json, avant ou après l’URL : %j',
    (argv) => {
      expect(parseCliArgs(argv)).toEqual({ kind: 'audit', url: 'https://exemple.fr/', json: true });
    },
  );

  it.each([[['--help']], [['-h']], [['https://exemple.fr/', '--help']]])('aide : %j', (argv) => {
    expect(parseCliArgs(argv)).toEqual({ kind: 'help' });
  });

  // Étape 2.2 : dossier des captures.
  it.each([
    [['https://exemple.fr/', '--out', 'captures']],
    [['--out=captures', 'https://exemple.fr/']],
  ])('--out <dossier> : %j', (argv) => {
    expect(parseCliArgs(argv)).toEqual({
      kind: 'audit',
      url: 'https://exemple.fr/',
      json: false,
      out: 'captures',
    });
  });

  it('sans --out : pas de propriété out', () => {
    expect(parseCliArgs(['https://exemple.fr/'])).not.toHaveProperty('out');
  });

  it.each([
    ['--out sans valeur', ['https://exemple.fr/', '--out'], /--out : nom de dossier manquant/],
    ['--out vide', ['https://exemple.fr/', '--out='], /--out : nom de dossier manquant/],
    ['aucun argument', [], /URL/],
    ['--json sans URL', ['--json'], /URL/],
    ['deux URL', ['https://a.fr/', 'https://b.fr/'], /une seule URL/],
    ['option inconnue', ['https://exemple.fr/', '--format=html'], /--format/],
  ])('%s : erreur d’usage', (_, argv, message) => {
    const command = parseCliArgs(argv);
    expect(command.kind).toBe('usage-error');
    expect(command.kind === 'usage-error' ? command.message : '').toMatch(message);
  });
});
