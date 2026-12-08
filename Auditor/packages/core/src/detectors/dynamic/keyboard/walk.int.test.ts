import { describe, expect, it } from 'vitest';
import { MAX_EXCERPT_LENGTH } from '../../../model/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { walkKeyboard, type FocusTarget, type KeyboardWalk, type WalkEnd } from './walk.ts';

const selectorOf = (target: FocusTarget | 'body'): string =>
  target === 'body' ? 'body' : target.selector;

/** Fin du parcours, éléments réduits à leur sélecteur. */
function summarizeEnd(end: WalkEnd): Record<string, unknown> {
  return 'at' in end ? { ...end, at: end.at.selector } : end;
}

/** Résumé comparable d'un parcours : sélecteurs seulement (ni uid ni extrait). */
function summarize(walk: KeyboardWalk) {
  return {
    start: walk.start?.selector ?? null,
    actives: walk.presses.map((p) => selectorOf(p.active)),
    expected: walk.expected.map((t) => t.selector),
    modal: walk.modal?.selector ?? null,
    frames: walk.frames,
    end: summarizeEnd(walk.end),
  };
}

async function walkFixture(name: string, options = {}) {
  const { page } = await useDetectorContext(`keyboard/${name}`);
  return walkKeyboard(page, options);
}

const NO_MODAL = { modal: null, frames: 0 };

describe('walkKeyboard : parcours réels des fixtures', () => {
  it.each([
    {
      fixture: 'healthy.html',
      summary: {
        start: null,
        // Groupe radio : un seul arrêt, sur le bouton coché ; racine fantôme : « >> ».
        actives: [
          '#accueil',
          '#bouton',
          '#zone',
          '#nom',
          '#r2',
          '#liste',
          '#texte',
          '#resume',
          '#hote >> #ombre',
          '#fin',
          'body',
          '#accueil',
        ],
        // Ni masqué, ni désactivé (lui-même ou par son fieldset), ni tabindex négatif, ni champ
        // caché, ni lien replié dans details, ni élément inerte.
        expected: [
          '#accueil',
          '#bouton',
          '#zone',
          '#nom',
          '#r2',
          '#liste',
          '#texte',
          '#resume',
          '#hote >> #ombre',
          '#fin',
        ],
        ...NO_MODAL,
        end: { kind: 'cycle' },
      },
    },
    {
      fixture: 'trap.html',
      summary: {
        start: null,
        actives: ['#avant', '#widget', '#widget', '#widget', '#widget'],
        expected: ['#avant', '#widget', '#apres'],
        ...NO_MODAL,
        end: { kind: 'stuck', at: '#widget', shiftTabExits: false, escapeExits: false },
      },
    },
    {
      fixture: 'trap-shift-exit.html',
      summary: {
        start: null,
        actives: ['#avant', '#widget', '#widget', '#widget', '#widget'],
        expected: ['#avant', '#widget', '#apres'],
        ...NO_MODAL,
        end: { kind: 'stuck', at: '#widget', shiftTabExits: true, escapeExits: null },
      },
    },
    {
      fixture: 'trap-escape-exit.html',
      summary: {
        start: null,
        actives: ['#avant', '#editeur', '#editeur', '#editeur', '#editeur'],
        expected: ['#avant', '#editeur', '#apres'],
        ...NO_MODAL,
        end: { kind: 'stuck', at: '#editeur', shiftTabExits: false, escapeExits: true },
      },
    },
    {
      fixture: 'loop.html',
      summary: {
        start: null,
        actives: ['#avant', '#accepter', '#refuser', '#accepter'],
        expected: ['#avant', '#accepter', '#refuser', '#apres'],
        ...NO_MODAL,
        end: { kind: 'loop', at: '#accepter' },
      },
    },
    {
      // Le focus tourne dans la boîte en passant par body ; le reste de la page est inerte.
      fixture: 'modal-native.html',
      summary: {
        start: '#ok',
        actives: ['#fermer', 'body', '#ok'],
        expected: ['#ok', '#fermer'],
        modal: '#dialogue',
        frames: 0,
        end: { kind: 'cycle' },
      },
    },
    {
      fixture: 'modal-aria.html',
      summary: {
        start: '#accepter',
        actives: ['#fermer', '#accepter'],
        expected: ['#accepter', '#fermer'],
        modal: '#dialogue',
        frames: 0,
        end: { kind: 'cycle' },
      },
    },
    {
      fixture: 'unreached.html',
      summary: {
        start: null,
        actives: ['#debut', '#suivant', '#fin', 'body', '#debut'],
        expected: ['#debut', '#saute', '#suivant', '#fin'],
        ...NO_MODAL,
        end: { kind: 'cycle' },
      },
    },
    {
      // body au milieu du parcours : le focus est retiré, le parcours continue.
      fixture: 'focus-removed.html',
      summary: {
        start: null,
        actives: ['#debut', 'body', '#fin', 'body', '#debut'],
        expected: ['#debut', '#fuyant', '#fin'],
        ...NO_MODAL,
        end: { kind: 'cycle' },
      },
    },
    {
      fixture: 'autofocus.html',
      summary: {
        start: '#recherche',
        actives: ['#chercher', '#fin', 'body', '#debut', '#recherche'],
        expected: ['#debut', '#recherche', '#chercher', '#fin'],
        ...NO_MODAL,
        end: { kind: 'cycle' },
      },
    },
    {
      // Le cadre reste actif tant que le focus parcourt ses liens : pas un piège.
      fixture: 'frame.html',
      summary: {
        start: null,
        actives: ['#avant', '#cadre', '#cadre', '#apres', 'body', '#avant'],
        expected: ['#avant', '#apres'],
        modal: null,
        frames: 1,
        end: { kind: 'cycle' },
      },
    },
    {
      // Cas particuliers (ajoutés en phase de code) : second summary, zone éditable imbriquée,
      // vidéo à contrôles, modale ARIA masquée, bouton sans id.
      fixture: 'inventory.html',
      summary: {
        start: null,
        actives: [
          '#resume',
          '#editable',
          '#video',
          'body > main:nth-of-type(1) > button:nth-of-type(1)',
          'body',
          '#resume',
        ],
        expected: [
          '#resume',
          '#editable',
          '#video',
          'body > main:nth-of-type(1) > button:nth-of-type(1)',
        ],
        ...NO_MODAL,
        end: { kind: 'cycle' },
      },
    },
    {
      // Tab bloqué sur tout le document : le focus ne quitte jamais body.
      fixture: 'tab-blocked.html',
      summary: {
        start: null,
        actives: ['body', 'body'],
        expected: ['#premier', '#second'],
        ...NO_MODAL,
        end: { kind: 'empty' },
      },
    },
    {
      fixture: 'empty.html',
      summary: {
        start: null,
        actives: ['body', 'body'],
        expected: [],
        ...NO_MODAL,
        end: { kind: 'empty' },
      },
    },
  ])('$fixture', async ({ fixture, summary }) => {
    expect(summarize(await walkFixture(fixture))).toEqual(summary);
  });
});

describe('walkKeyboard : détail des éléments relevés', () => {
  it('élément décrit : sélecteur, balise, nom (aria-label), extrait', async () => {
    const walk = await walkFixture('trap.html');
    expect(walk.presses[1]?.active).toMatchObject({
      selector: '#widget',
      tag: 'div',
      name: 'Zone de saisie libre',
    });
    const widget = walk.presses[1]?.active;
    expect(widget !== 'body' && widget?.html.startsWith('<div id="widget" tabindex="0"')).toBe(
      true,
    );
  });

  it('nom tiré du texte, espaces réduits ; boutons radio d’un groupe', async () => {
    const walk = await walkFixture('healthy.html');
    const byId = new Map(walk.expected.map((t) => [t.selector, t]));
    expect(byId.get('#resume')?.name).toBe('Plus de détails');
    expect(byId.get('#hote >> #ombre')?.name).toBe('Dans l’ombre');
    expect(byId.get('#r2')?.radioGroup).toEqual(expect.any(String));
    expect(byId.get('#bouton')?.radioGroup).toBeUndefined();
  });

  it('un même élément garde son uid : attendu, point de départ, retour en fin de parcours', async () => {
    const walk = await walkFixture('autofocus.html');
    const last = walk.presses.at(-1)?.active;
    expect(last !== 'body' && last?.uid).toBe(walk.start?.uid);
    expect(walk.expected[1]?.uid).toBe(walk.start?.uid);
  });

  it('journal des prises de focus : l’élément dans une racine fantôme, pas son hôte', async () => {
    const walk = await walkFixture('healthy.html');
    expect(walk.presses[8]?.focused.map((t) => t.selector)).toEqual(['#hote >> #ombre']);
  });

  it('journal des focusin : l’élément sauté a reçu le focus pendant l’appui', async () => {
    const walk = await walkFixture('unreached.html');
    expect(walk.presses[1]?.focused.map((t) => t.selector)).toEqual(['#saute', '#suivant']);
  });

  it('journal des focusin : l’élément qui retire son focus, puis body', async () => {
    const walk = await walkFixture('focus-removed.html');
    expect(walk.presses[1]?.focused.map((t) => t.selector)).toEqual(['#fuyant']);
    // Fin naturelle : body sans focusin.
    expect(walk.presses[3]).toEqual({ active: 'body', focused: [] });
  });

  it('nom coupé à 60 caractères ; extrait tronqué à la longueur commune', async () => {
    const walk = await walkFixture('inventory.html');
    const button = walk.expected[3];
    expect(button?.name).toBe('Un intitulé de bouton beaucoup trop long pour tenir dans un…');
    expect(button?.name).toHaveLength(60);
    expect(button?.html).toHaveLength(MAX_EXCERPT_LENGTH);
    expect(button?.html.endsWith('…')).toBe(true);
  });

  it('limite d’appuis : parcours arrêté', async () => {
    const walk = await walkFixture('healthy.html', { maxPresses: 3 });
    expect(walk.presses).toHaveLength(3);
    expect(walk.end).toEqual({ kind: 'limit' });
  });
});
