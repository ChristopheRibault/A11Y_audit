import { describe, expect, it } from 'vitest';
import { AI_TEXT_DETECTOR_VERSION, AI_TEXT_TASKS, type AiTextTask } from './tasks.ts';

function taskFor(criterion: string): AiTextTask {
  const task = AI_TEXT_TASKS.find((t) => t.criterion === criterion);
  if (task === undefined) throw new Error(`Aucune tâche pour ${criterion}`);
  return task;
}

describe('AI_TEXT_TASKS', () => {
  it('quatre tâches, une par critère : détecteur, critère, famille', () => {
    expect(AI_TEXT_TASKS.map((t) => [t.detectorId, t.criterion, t.family])).toEqual([
      ['ai-image-alt', '1.3', 'images'],
      ['ai-link', '6.1', 'links'],
      ['ai-page-title', '8.6', 'page'],
      ['ai-field-label', '11.2', 'fields'],
    ]);
  });

  // Intitulés du référentiel 0.3, liens Markdown remplacés par leur texte ; espace insécable avant « ? ».
  it.each([
    [
      '1.3',
      'Pour chaque image porteuse d’information ayant une alternative textuelle, cette alternative est-elle pertinente (hors cas particuliers) ?',
    ],
    ['6.1', 'Chaque lien est-il explicite (hors cas particuliers) ?'],
    ['8.6', 'Pour chaque page web ayant un titre de page, ce titre est-il pertinent ?'],
    [
      '11.2',
      'Chaque étiquette associée à un champ de formulaire est-elle pertinente (hors cas particuliers) ?',
    ],
  ])('%s : intitulé officiel, Markdown retiré', (criterion, title) => {
    expect(taskFor(criterion).criterionTitle).toBe(title);
  });

  it.each([
    ['1.3', ["Tu ne vois pas l'image", 'nom de fichier', 'destination', 'incertain']],
    ['6.1', ['cliquez ici', 'en savoir plus', 'lire la suite', 'adresse brute']],
    ['8.6', ['plan des titres', 'Accueil', 'nom du site']],
    ['11.2', ['Champ 1', 'fonction', 'contradictoires']],
  ])('%s : points d’attention propres au critère', (criterion, words) => {
    for (const word of words) expect(taskFor(criterion).guide).toContain(word);
  });

  it('version des consignes : 1.1.0 (guides 1.3 et 6.1 revus après l’essai sur la démo W3C)', () => {
    expect(AI_TEXT_DETECTOR_VERSION).toBe('1.1.0');
  });

  // Correction après l'essai sur la démo W3C : « W3C logo » sur un lien nomme sa destination.
  it.each(['1.3', '6.1'])(
    '%s : nommer la destination suffit, même avec le mot « logo »',
    (criterion) => {
      const { guide } = taskFor(criterion);
      expect(guide).toContain('nomme la destination');
      expect(guide).toContain('même avec le mot « logo »');
    },
  );

  it('1.3 : seule une image-lien décrite sans sa destination est défavorable', () => {
    const { guide } = taskFor('1.3');
    expect(guide).not.toContain("décrit la forme quand l'image est un lien");
    expect(guide).toContain('décrit seulement l’image sans nommer la destination');
  });
});
