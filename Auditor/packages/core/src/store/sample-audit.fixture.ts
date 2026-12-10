import { aggregatePage } from '../aggregate/index.ts';
import type { PageSnapshot } from '../collect/index.ts';
import type { DetectorRun, Finding } from '../model/index.ts';
import type { RgaaReferential } from '../referential/index.ts';
import type { ReportInfo } from '../report/index.ts';
import { aggregateSample, type SampleAudit, type SamplePageAudit } from '../sample/index.ts';

/**
 * Audit d'échantillon de fixture (spec 4.3, §10) : toutes les formes de données à enregistrer.
 * - page-1 : constats `certain`, `review`, `ai` et `?`, preuves des quatre sortes, champs facultatifs
 *   des constats, exécution en échec, « non applicable », analyse d'échantillon, avertissements ;
 * - page-2 : page non auditable ;
 * - page-3 : instantané aux valeurs nulles, ensemble et type de page, aucun constat.
 */

export const DOM_PAGE_1 =
  '<!DOCTYPE html><html lang="fr"><head><title>Accueil</title></head><body><p>Café « crème »</p></body></html>';
export const DOM_PAGE_3 = '<html><body><p>Contact</p></body></html>';
/** Début d'un fichier PNG, puis quelques octets. */
export const CAPTURE_PAGE_1 = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
]);
export const CAPTURE_PAGE_3 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 8, 7]);

/** Texte aux caractères à garder tels quels : espace insécable, guillemets, apostrophe, émoji. */
export const SPECIAL_TEXT =
  'Intitulé « Cliquez ici » : peu explicite ; l’apostrophe, l\'autre, 🎯 "fin"';

const at = (seconds: number) => `2026-12-10T10:00:${String(seconds).padStart(2, '0')}.000Z`;

function snapshot(url: string, overrides: Partial<PageSnapshot>): PageSnapshot {
  return {
    requestedUrl: url,
    finalUrl: url,
    status: 200,
    contentType: 'text/html; charset=utf-8',
    doctype: { name: 'html', publicId: '', systemId: '' },
    lang: 'fr',
    title: 'Accueil',
    dom: '',
    screenshot: new Uint8Array(),
    viewport: { width: 1280, height: 800 },
    browser: { name: 'chromium', version: '159.0.7000.0' },
    collectedAt: at(0),
    durationMs: 812,
    warnings: [],
    ...overrides,
  };
}

const finding = (overrides: Partial<Finding> & Pick<Finding, 'criterion' | 'level'>): Finding => ({
  detector: 'axe',
  ruleId: 'regle',
  message: 'Constat',
  evidence: [{ kind: 'element', selector: '#x' }],
  ...overrides,
});

const RUNS_PAGE_1: DetectorRun[] = [
  {
    detector: 'axe',
    detectorVersion: '4.14.1',
    criteria: ['1.1', '3.2', '8.2'],
    startedAt: at(1),
    durationMs: 950,
    outcome: 'succeeded',
    result: {
      findings: [
        finding({
          criterion: '1.1',
          test: '1.1.1',
          level: 'certain',
          ruleId: 'image-alt',
          message: 'Image sans alternative',
          recommendation: 'Ajouter un attribut alt.',
          helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/image-alt?lang=fr',
          evidence: [
            { kind: 'element', selector: 'img.logo', html: '<img class="logo" src="logo.png">' },
            { kind: 'excerpt', label: 'Fichier', value: 'logo.png' },
          ],
        }),
        finding({
          criterion: '3.2',
          level: 'review',
          ruleId: 'color-contrast',
          message: 'Contraste à vérifier',
          evidence: [
            { kind: 'element', selector: 'p.note' },
            { kind: 'measure', name: 'contraste', value: 4.1, unit: ':1', expected: '≥ 4.5' },
          ],
        }),
        finding({
          criterion: '?',
          level: 'review',
          ruleId: 'regle-inconnue',
          message: 'Règle non rattachée',
        }),
        // Deuxième constat du 1.1 : l'ordre des constats d'un critère doit être gardé.
        finding({
          criterion: '1.1',
          level: 'certain',
          ruleId: 'image-alt',
          message: 'Seconde image',
        }),
      ],
      notApplicable: [],
      warnings: ['Avertissement d’axe'],
    },
  },
  {
    detector: 'dom-inventory',
    detectorVersion: '1.0.0',
    criteria: [],
    startedAt: at(2),
    durationMs: 12,
    outcome: 'succeeded',
    result: { findings: [], notApplicable: ['5.1', '5.2'], warnings: [] },
  },
  {
    detector: 'keyboard',
    detectorVersion: '1.0.0',
    criteria: ['12.9'],
    startedAt: at(3),
    durationMs: 2100,
    outcome: 'succeeded',
    result: {
      findings: [
        finding({
          criterion: '12.9',
          test: '12.9.1',
          detector: 'keyboard',
          level: 'certain',
          ruleId: 'keyboard-trap',
          message: 'Piège au clavier',
          evidence: [
            { kind: 'element', selector: '#piege' },
            { kind: 'screenshot', ref: 'page-1/keyboard/piege.png' },
          ],
        }),
      ],
      notApplicable: [],
      warnings: [],
    },
  },
  {
    detector: 'reflow',
    detectorVersion: '1.0.0',
    criteria: ['10.11'],
    startedAt: at(5),
    durationMs: 60000,
    outcome: 'failed',
    error: { message: 'Délai dépassé (60 s).' },
  },
  {
    detector: 'ai-link',
    detectorVersion: '1.1.0/fake/mini',
    criteria: ['6.1'],
    startedAt: at(6),
    durationMs: 3000,
    outcome: 'succeeded',
    result: {
      findings: [
        finding({
          criterion: '6.1',
          test: '6.1.1',
          detector: 'ai-link',
          level: 'ai',
          ruleId: 'ai-link-not-explicit',
          message: SPECIAL_TEXT,
          recommendation: 'Proposition de l’IA : « Lire l’article »',
          evidence: [
            { kind: 'element', selector: 'a.plus' },
            { kind: 'excerpt', value: SPECIAL_TEXT },
          ],
        }),
      ],
      notApplicable: [],
      warnings: [],
    },
  },
  {
    detector: 'site-consistency',
    detectorVersion: '1.0.0',
    criteria: ['12.2'],
    startedAt: at(9),
    durationMs: 4,
    outcome: 'succeeded',
    result: {
      findings: [
        finding({
          criterion: '12.2',
          detector: 'site-consistency',
          level: 'review',
          ruleId: 'navigation-moved',
          message: 'Menu déplacé',
          evidence: [{ kind: 'measure', name: 'écart', value: 120, unit: 'px' }],
        }),
      ],
      notApplicable: [],
      warnings: [],
    },
  },
];

const RUNS_PAGE_3: DetectorRun[] = [
  {
    detector: 'axe',
    detectorVersion: '4.14.1',
    criteria: ['1.1', '3.2', '8.2'],
    startedAt: at(20),
    durationMs: 700,
    outcome: 'succeeded',
    result: { findings: [], notApplicable: [], warnings: [] },
  },
];

/** Audit neuf à chaque appel : un test peut le modifier sans toucher les autres. */
export function sampleAuditFixture(referential: RgaaReferential): SampleAudit {
  return structuredClone(buildSampleAudit(referential));
}

function buildSampleAudit(referential: RgaaReferential): SampleAudit {
  const page1: SamplePageAudit = {
    id: 'page-1',
    planned: { url: 'https://exemple.fr/', label: 'Accueil', type: 'accueil' },
    audit: {
      ok: true,
      snapshot: snapshot('https://exemple.fr/', {
        dom: DOM_PAGE_1,
        screenshot: CAPTURE_PAGE_1,
        warnings: ['Avertissement de collecte'],
      }),
      runs: RUNS_PAGE_1,
      aggregation: {
        ...aggregatePage(RUNS_PAGE_1, referential),
        warnings: ['Avertissement d’agrégation'],
      },
    },
  };
  const page2: SamplePageAudit = {
    id: 'page-2',
    planned: { url: 'https://exemple.fr/absente', label: 'Absente' },
    audit: {
      ok: false,
      requestedUrl: 'https://exemple.fr/absente',
      error: { kind: 'http_status', status: 404, message: 'Réponse HTTP 404.' },
    },
  };
  const page3: SamplePageAudit = {
    id: 'page-3',
    planned: { url: 'https://exemple.fr/contact?x=1', type: 'contact', group: 'blog' },
    audit: {
      ok: true,
      snapshot: snapshot('https://exemple.fr/contact?x=1', {
        finalUrl: 'https://exemple.fr/contact',
        contentType: null,
        doctype: null,
        lang: null,
        title: null,
        dom: DOM_PAGE_3,
        screenshot: CAPTURE_PAGE_3,
        collectedAt: at(19),
      }),
      runs: RUNS_PAGE_3,
      aggregation: aggregatePage(RUNS_PAGE_3, referential),
    },
  };
  const pages = [page1, page2, page3];
  return {
    plan: { pages: pages.map((page) => page.planned) },
    pages,
    aggregation: aggregateSample(
      pages.map((page) => ({
        id: page.id,
        aggregation: page.audit.ok ? page.audit.aggregation : null,
      })),
      referential,
    ),
    warnings: ['Avertissement de l’échantillon'],
  };
}

export function reportInfoFixture(referential: RgaaReferential): ReportInfo {
  return {
    engine: { name: '@a11y-auditor/core', version: '0.0.0' },
    referential,
    ai: { provider: 'fake', model: 'mini', spentUsd: 0.0123, maxUsd: 1 },
  };
}
