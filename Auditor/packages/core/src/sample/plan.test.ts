import { describe, expect, it } from 'vitest';
import {
  MAX_PLAN_PAGES,
  PAGE_TYPES,
  pageIdOf,
  parseAuditPlan,
  planFromUrls,
  type ParsedPlan,
} from './plan.ts';

function messageOf(parsed: ParsedPlan): string {
  return parsed.ok ? '' : parsed.message;
}

describe('parseAuditPlan : plan valide', () => {
  it('adresses, libellés et types facultatifs, ordre gardé', () => {
    const raw = {
      pages: [
        { url: 'https://exemple.fr/', label: 'Accueil', type: 'accueil' },
        { url: 'https://exemple.fr/contact', type: 'contact' },
        { url: 'http://exemple.fr/actualites', label: 'Actualités' },
      ],
    };
    expect(parseAuditPlan(raw)).toEqual({ ok: true, plan: raw });
  });

  it('types : les pages obligatoires de l’échantillon, et « autre »', () => {
    expect(PAGE_TYPES).toEqual([
      'accueil',
      'contact',
      'mentions-legales',
      'accessibilite',
      'plan-du-site',
      'aide',
      'authentification',
      'autre',
    ]);
  });

  it(`jusqu’à ${MAX_PLAN_PAGES} pages`, () => {
    expect(MAX_PLAN_PAGES).toBe(50);
    const pages = Array.from({ length: 50 }, (_, i) => ({ url: `https://exemple.fr/${i}` }));
    expect(parseAuditPlan({ pages }).ok).toBe(true);
  });
});

describe('parseAuditPlan : ensembles de pages (étape 4.2)', () => {
  it('group facultatif, gardé tel quel ; 50 caractères au plus', () => {
    const raw = {
      pages: [
        { url: 'https://exemple.fr/', type: 'accueil' },
        { url: 'https://exemple.fr/blog/', group: 'blog' },
        { url: 'https://exemple.fr/compte/', group: 'x'.repeat(50) },
      ],
    };
    expect(parseAuditPlan(raw)).toEqual({ ok: true, plan: raw });
  });
});

describe('parseAuditPlan : plan refusé', () => {
  it.each<[string, unknown, RegExp]>([
    ['pas un objet', 'https://exemple.fr/', /^Plan d'audit invalide : \(racine\) : /],
    ['pages absent', {}, /^Plan d'audit invalide : pages : /],
    ['aucune page', { pages: [] }, /pages : au moins une page/],
    [
      '51 pages',
      { pages: Array.from({ length: 51 }, (_, i) => ({ url: `https://exemple.fr/${i}` })) },
      /pages : 50 pages au plus \(51 reçues\)/,
    ],
    ['adresse invalide', { pages: [{ url: 'exemple.fr' }] }, /pages\.0\.url : /],
    ['adresse non HTTP', { pages: [{ url: 'ftp://exemple.fr/' }] }, /pages\.0\.url : /],
    [
      'type inconnu',
      { pages: [{ url: 'https://exemple.fr/', type: 'blog' }] },
      /pages\.0\.type : /,
    ],
    ['libellé vide', { pages: [{ url: 'https://exemple.fr/', label: '' }] }, /pages\.0\.label : /],
    ['champ inconnu', { pages: [{ url: 'https://exemple.fr/', titre: 'Accueil' }] }, /pages\.0 : /],
    // Étape 4.2 : ensemble de pages.
    ['ensemble vide', { pages: [{ url: 'https://exemple.fr/', group: '' }] }, /pages\.0\.group : /],
    [
      'ensemble de 51 caractères',
      { pages: [{ url: 'https://exemple.fr/', group: 'x'.repeat(51) }] },
      /pages\.0\.group : /,
    ],
  ])('%s', (_, raw, message) => {
    const parsed = parseAuditPlan(raw);
    expect(parsed.ok).toBe(false);
    expect(messageOf(parsed)).toMatch(message);
  });

  it('même adresse deux fois : refusé, la page d’origine citée', () => {
    const parsed = parseAuditPlan({
      pages: [
        { url: 'https://exemple.fr/' },
        { url: 'https://exemple.fr/contact' },
        { url: 'https://exemple.fr/' },
      ],
    });
    expect(messageOf(parsed)).toBe(
      "Plan d'audit invalide : pages.2.url : adresse déjà présente (page-1).",
    );
  });
});

describe('planFromUrls', () => {
  it('une page par adresse, sans libellé ni type', () => {
    expect(planFromUrls(['https://a.fr/', 'https://a.fr/b'])).toEqual({
      ok: true,
      plan: { pages: [{ url: 'https://a.fr/' }, { url: 'https://a.fr/b' }] },
    });
  });

  it('mêmes règles que le fichier : doublon refusé', () => {
    expect(messageOf(planFromUrls(['https://a.fr/', 'https://a.fr/']))).toContain(
      'adresse déjà présente (page-1)',
    );
  });
});

describe('pageIdOf', () => {
  it('page-1, page-2… selon la position', () => {
    expect([0, 1, 9].map(pageIdOf)).toEqual(['page-1', 'page-2', 'page-10']);
  });
});
