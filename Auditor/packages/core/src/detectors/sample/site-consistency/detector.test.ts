import { describe, expect, it } from 'vitest';
import { analyzeSiteConsistency } from './analyze.ts';
import { outcomeOf, ruleIdsOf } from './analyze-test-helpers.fixture.ts';
import {
  SITE_CONSISTENCY_DETECTOR_ID,
  SITE_CONSISTENCY_DETECTOR_VERSION,
  createSiteConsistencyDetector,
} from './detector.ts';
import { box, features, field, nav, pageData } from './site-features.fixture.ts';

describe('analyzeSiteConsistency : les quatre analyses réunies', () => {
  it('critères dans l’ordre 11.3, 12.1, 12.2, 12.4, 12.5 ; constats dans cet ordre', () => {
    const moved = features({
      navBlocks: [nav('#menu', { name: 'Menu principal', rect: box(0, 300) })],
      sitemap: null,
      search: null,
      fields: [
        field('#a', 'Courriel', { autocomplete: 'email' }),
        field('#b', 'E-mail', { autocomplete: 'email' }),
      ],
    });
    const analysis = analyzeSiteConsistency([
      pageData('page-1', features(), { type: 'accueil' }),
      pageData('page-2'),
      pageData('page-3', moved),
    ]);
    expect(outcomeOf(analysis, 'page-1').criteria).toEqual([
      '11.3',
      '12.1',
      '12.2',
      '12.4',
      '12.5',
    ]);
    expect(outcomeOf(analysis, 'page-1').result.notApplicable).toEqual(['12.2']);
    expect(ruleIdsOf(analysis, 'page-3')).toEqual([
      'label-inconsistent',
      'navigation-systems-missing',
      'navigation-moved',
      'sitemap-access-missing',
      'search-access-missing',
    ]);
  });

  it('avertissements des analyses réunis', () => {
    const data = features({ sitemap: null, search: null });
    const analysis = analyzeSiteConsistency([pageData('page-1', data), pageData('page-2', data)]);
    expect(analysis.warnings).toEqual([
      'Aucun accès au plan du site repéré dans l’ensemble « site ».',
      'Aucun accès au moteur de recherche repéré dans l’ensemble « site ».',
    ]);
  });

  it('avertissements du relevé de chaque page recopiés dans son résultat', () => {
    const data = features({ warnings: ['200 champs au plus relevés (230 dans la page).'] });
    const analysis = analyzeSiteConsistency([pageData('page-1', data)]);
    expect(outcomeOf(analysis, 'page-1').result.warnings).toEqual([
      '200 champs au plus relevés (230 dans la page).',
    ]);
  });
});

describe('createSiteConsistencyDetector', () => {
  it('identité, version et critères', () => {
    const detector = createSiteConsistencyDetector();
    expect(SITE_CONSISTENCY_DETECTOR_ID).toBe('site-consistency');
    expect(SITE_CONSISTENCY_DETECTOR_VERSION).toBe('1.0.0');
    expect(detector).toMatchObject({
      id: 'site-consistency',
      version: '1.0.0',
      criteria: ['11.3', '12.1', '12.2', '12.4', '12.5'],
    });
  });

  it('analyse : celle de analyzeSiteConsistency', () => {
    const pages = [pageData('page-1'), pageData('page-2', features({ search: null }))];
    expect(createSiteConsistencyDetector().analyze(pages)).toEqual(analyzeSiteConsistency(pages));
  });
});
