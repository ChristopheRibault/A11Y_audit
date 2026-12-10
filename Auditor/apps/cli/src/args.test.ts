import { describe, expect, it } from 'vitest';
import { parseCliArgs } from './args.ts';

/**
 * Réglages de l'IA par défaut (étape 3.4) : active si configurée, cache. Sans `--ai-budget`,
 * pas de plafond dans la commande : la CLI le calcule selon le nombre de pages (étape 4.1).
 */
const AI_DEFAULTS = { ai: true, cache: true };

describe('parseCliArgs', () => {
  it('une URL seule : audit, résumé texte', () => {
    expect(parseCliArgs(['https://exemple.fr/'])).toEqual({
      kind: 'audit',
      urls: ['https://exemple.fr/'],
      json: false,
      ...AI_DEFAULTS,
    });
  });

  it.each([[['--json', 'https://exemple.fr/']], [['https://exemple.fr/', '--json']]])(
    '--json, avant ou après l’URL : %j',
    (argv) => {
      expect(parseCliArgs(argv)).toEqual({
        kind: 'audit',
        urls: ['https://exemple.fr/'],
        json: true,
        ...AI_DEFAULTS,
      });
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
      urls: ['https://exemple.fr/'],
      json: false,
      out: 'captures',
      ...AI_DEFAULTS,
    });
  });

  // Étape 4.1 : échantillon.
  it('plusieurs adresses : un audit d’échantillon, ordre gardé', () => {
    expect(parseCliArgs(['https://a.fr/', '--json', 'https://a.fr/contact'])).toEqual({
      kind: 'audit',
      urls: ['https://a.fr/', 'https://a.fr/contact'],
      json: true,
      ...AI_DEFAULTS,
    });
  });

  it.each([[['--plan', 'plan.json']], [['--plan=plan.json', '--json']]])(
    '--plan <fichier> : %j',
    (argv) => {
      expect(parseCliArgs(argv)).toMatchObject({ kind: 'audit', urls: [], plan: 'plan.json' });
    },
  );

  it('sans --plan ni --ai-budget : pas de propriété plan ni aiBudgetUsd', () => {
    const command = parseCliArgs(['https://exemple.fr/']);
    expect(command).not.toHaveProperty('plan');
    expect(command).not.toHaveProperty('aiBudgetUsd');
  });

  it('sans --out : pas de propriété out', () => {
    expect(parseCliArgs(['https://exemple.fr/'])).not.toHaveProperty('out');
  });

  // Étape 4.3 : enregistrement de l'audit.
  it.each([
    [['https://exemple.fr/', '--data', 'donnees'], { data: 'donnees' }],
    [['--data=donnees', 'https://exemple.fr/'], { data: 'donnees' }],
    [['https://exemple.fr/', '--name', 'Recette « v2 »'], { name: 'Recette « v2 »' }],
    [
      ['https://exemple.fr/', '--data', 'donnees', '--name=Essai'],
      { data: 'donnees', name: 'Essai' },
    ],
    // Conflit avec --out vérifié par runCli (il vaut aussi pour A11Y_DATA_DIR).
    [
      ['https://exemple.fr/', '--data', 'donnees', '--out', 'captures'],
      { data: 'donnees', out: 'captures' },
    ],
  ])('--data <dossier>, --name <texte> : %j', (argv, expected) => {
    expect(parseCliArgs(argv)).toEqual({
      kind: 'audit',
      urls: ['https://exemple.fr/'],
      json: false,
      ...AI_DEFAULTS,
      ...expected,
    });
  });

  it('sans --data ni --name : pas de propriété data ni name', () => {
    const command = parseCliArgs(['https://exemple.fr/']);
    expect(command).not.toHaveProperty('data');
    expect(command).not.toHaveProperty('name');
  });

  // Étape 3.4 : IA.
  it.each([
    [['https://exemple.fr/', '--no-ai'], { ai: false }],
    [['--no-cache', 'https://exemple.fr/'], { cache: false }],
    [['https://exemple.fr/', '--ai-budget', '0.5'], { aiBudgetUsd: 0.5 }],
    [['https://exemple.fr/', '--ai-budget=2'], { aiBudgetUsd: 2 }],
    [['https://exemple.fr/', '--ai-budget', '0'], { aiBudgetUsd: 0 }],
    [['https://exemple.fr/', '--ai-budget', '0,25'], { aiBudgetUsd: 0.25 }],
    [
      ['https://exemple.fr/', '--no-ai', '--no-cache', '--ai-budget', '3'],
      { ai: false, cache: false, aiBudgetUsd: 3 },
    ],
  ])('options de l’IA : %j', (argv, expected) => {
    expect(parseCliArgs(argv)).toEqual({
      kind: 'audit',
      urls: ['https://exemple.fr/'],
      json: false,
      ...AI_DEFAULTS,
      ...expected,
    });
  });

  it.each([
    ['--ai-budget sans valeur', ['https://exemple.fr/', '--ai-budget']],
    ['--ai-budget vide', ['https://exemple.fr/', '--ai-budget=']],
    ['--ai-budget non numérique', ['https://exemple.fr/', '--ai-budget', 'abc']],
    ['--ai-budget négatif', ['https://exemple.fr/', '--ai-budget=-1']],
    ['--ai-budget infini', ['https://exemple.fr/', '--ai-budget', 'Infinity']],
    ['--ai-budget avec unité', ['https://exemple.fr/', '--ai-budget', '1$']],
  ])('%s : erreur d’usage', (_, argv) => {
    const command = parseCliArgs(argv);
    expect(command.kind).toBe('usage-error');
    expect(command.kind === 'usage-error' ? command.message : '').toMatch(
      /^--ai-budget : montant en dollars attendu \(nombre positif ou nul/,
    );
  });

  it.each([
    ['--out sans valeur', ['https://exemple.fr/', '--out'], /--out : nom de dossier manquant/],
    ['--out vide', ['https://exemple.fr/', '--out='], /--out : nom de dossier manquant/],
    ['aucun argument', [], /URL/],
    ['--json sans URL', ['--json'], /URL/],
    ['--plan sans valeur', ['--plan'], /--plan : nom de fichier manquant/],
    ['--plan vide', ['--plan='], /--plan : nom de fichier manquant/],
    [
      '--plan et une adresse',
      ['--plan', 'plan.json', 'https://a.fr/'],
      /--plan ne se combine pas avec des adresses/,
    ],
    ['option inconnue', ['https://exemple.fr/', '--format=html'], /--format/],
    [
      '--data sans valeur',
      ['https://exemple.fr/', '--data'],
      /^--data : nom de dossier manquant\.$/,
    ],
    ['--data vide', ['https://exemple.fr/', '--data='], /^--data : nom de dossier manquant\.$/],
    [
      '--name sans valeur',
      ['https://exemple.fr/', '--name'],
      /^--name : nom de l’audit manquant\.$/,
    ],
    [
      '--name blanc',
      ['https://exemple.fr/', '--name', '  '],
      /^--name : nom de l’audit manquant\.$/,
    ],
  ])('%s : erreur d’usage', (_, argv, message) => {
    const command = parseCliArgs(argv);
    expect(command.kind).toBe('usage-error');
    expect(command.kind === 'usage-error' ? command.message : '').toMatch(message);
  });
});
