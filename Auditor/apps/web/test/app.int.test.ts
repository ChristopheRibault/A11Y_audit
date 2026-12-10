import { join } from 'node:path';
import {
  auditPage,
  createAxeDetector,
  createFocusVisibleDetector,
  createHtmlChecksDetector,
  createKeyboardDetector,
  createNuHtmlDetector,
  createOrientationDetector,
  createReflowDetector,
  createSkipLinkDetector,
  createTextSpacingDetector,
  createTextZoomDetector,
  loadRgaaReferential,
  runAxe,
  type Finding,
} from '@a11y-auditor/core';
import { createMemoryArtifactStore, openSqliteAuditRepository } from '@a11y-auditor/core/store';
import { newGuardedContext } from '@a11y-auditor/core/testing';
import { reportInfoFixture, sampleAuditFixture } from '@a11y-auditor/core/testing/unit';
import { describe, expect, inject, it, onTestFinished } from 'vitest';
import { AUDIT_ID, OTHER_ID } from './web-fixtures.ts';

// Types de Playwright tirés du harnais du cœur (l'application ne dépend pas de Playwright).
type BrowserContext = Awaited<ReturnType<typeof newGuardedContext>>['context'];
type Page = Awaited<ReturnType<BrowserContext['newPage']>>;

const web = inject('web');
const referential = loadRgaaReferential('4.1.2');
const REMINDER =
  'Pré-audit automatique : propositions à valider par un auditeur, pas un audit officiel.';

/** Contexte où seule l'application testée (et le serveur des fixtures) est joignable. */
async function appContext(base: string): Promise<{ context: BrowserContext; blocked: string[] }> {
  const { context, blockedRequests } = await newGuardedContext({ allowedOrigins: [base] });
  onTestFinished(async () => {
    await context.close();
    expect(blockedRequests, 'requêtes hors de 127.0.0.1').toEqual([]);
  });
  return { context, blocked: blockedRequests };
}

async function open(base: string, path: string): Promise<{ page: Page; status: number | null }> {
  const { context } = await appContext(base);
  const page = await context.newPage();
  const response = await page.goto(new URL(path, base).href, { waitUntil: 'load' });
  return { page, status: response?.status() ?? null };
}

/** Texte des cellules de chaque ligne du corps d'un tableau. */
function rowsOf(page: Page, caption: string): Promise<string[][]> {
  return page
    .getByRole('table', { name: caption })
    .locator('tbody tr')
    .evaluateAll((rows) =>
      rows.map((row) =>
        [...row.querySelectorAll('th, td')].map((cell) =>
          (cell.textContent ?? '').replace(/\s+/g, ' ').trim(),
        ),
      ),
    );
}

describe('mise en page commune (spec 5.1, §6)', () => {
  it('langue, rappel, en-tête, pied de page, zone principale, lien d’évitement en premier', async () => {
    const { page } = await open(web.full, '/');
    expect(await page.locator('html').getAttribute('lang')).toBe('fr');
    await expect.poll(() => page.getByText(REMINDER).count()).toBe(1);
    expect(
      await page
        .getByRole('banner')
        .getByRole('link', { name: 'A11Y Auditor' })
        .getAttribute('href'),
    ).toBe('/');
    expect(await page.getByRole('contentinfo').count()).toBe(1);
    expect(await page.locator('main#contenu').count()).toBe(1);
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    expect(await focused.textContent()).toBe('Aller au contenu');
    expect(await focused.getAttribute('href')).toBe('#contenu');
  });
});

describe('liste des audits : / (spec 5.1, §6.1)', () => {
  it('titre, tableau du plus récent au plus ancien, avancement après décisions', async () => {
    const { page, status } = await open(web.full, '/');
    expect(status).toBe(200);
    expect(await page.title()).toBe('Audits – A11Y Auditor');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Audits');
    const rows = await rowsOf(page, 'Audits enregistrés');
    expect(rows).toEqual([
      [
        'Audit du 11 décembre 2026',
        '11 décembre 2026 à 10:30',
        '3 pages (2 auditées, 1 non auditable)',
        '0 critère décidé sur 212',
        'À relire',
      ],
      [
        'Essai',
        '10 décembre 2026 à 13:00',
        '3 pages (2 auditées, 1 non auditable)',
        '2 critères décidés sur 212',
        'À relire',
      ],
    ]);
  });

  it('nom de l’audit : lien vers sa vue d’ensemble', async () => {
    const { page } = await open(web.full, '/');
    await page.getByRole('link', { name: 'Essai' }).click();
    await page.waitForURL(`**/audits/${AUDIT_ID}`);
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Essai');
  });
});

describe('vue d’ensemble d’un audit : /audits/<id> (spec 5.1, §6.2)', () => {
  it('titre, fil d’Ariane, informations, avancement', async () => {
    const { page, status } = await open(web.full, `/audits/${AUDIT_ID}`);
    expect(status).toBe(200);
    expect(await page.title()).toBe('Essai – A11Y Auditor');
    const crumbs = page.getByRole('navigation', { name: 'Fil d’Ariane' });
    expect(await crumbs.getByRole('link', { name: 'Audits' }).getAttribute('href')).toBe('/');
    expect(await crumbs.locator('[aria-current="page"]').textContent()).toBe('Essai');
    const main = page.getByRole('main');
    for (const text of [
      '10 décembre 2026 à 13:00',
      'RGAA 4.1.2',
      '@a11y-auditor/core 0.0.0',
      'fake mini, 0,0123 $ dépensés sur 1 $',
      'Avertissement de l’échantillon',
      '2 critères décidés sur 212',
    ]) {
      expect(await main.getByText(text, { exact: false }).count(), text).toBeGreaterThan(0);
    }
  });

  it('propositions de l’outil : cinq statuts en toutes lettres, total 106', async () => {
    const { page } = await open(web.full, `/audits/${AUDIT_ID}`);
    const rows = await rowsOf(page, 'Propositions de l’outil pour l’échantillon');
    expect(rows.map(([label]) => label)).toEqual([
      'Non conforme',
      'À vérifier',
      'Aucun problème détecté',
      'Non applicable',
      'Non évalué',
    ]);
    expect(rows.reduce((sum, row) => sum + Number(row[1]), 0)).toBe(106);
  });

  it('pages : id, titre, type, adresse en texte, raison d’échec', async () => {
    const { page } = await open(web.full, `/audits/${AUDIT_ID}`);
    const rows = await rowsOf(page, 'Pages de l’échantillon');
    expect(rows.map((row) => row.slice(0, 4))).toEqual([
      ['page-1', 'Accueil', 'Accueil', 'https://exemple.fr/'],
      ['page-2', 'Absente', '', 'https://exemple.fr/absente'],
      ['page-3', 'https://exemple.fr/contact?x=1', 'Contact', 'https://exemple.fr/contact?x=1'],
    ]);
    expect(rows[1]?.join(' ')).toContain('Réponse HTTP 404.');
    expect(await page.getByRole('main').locator('a[href^="https://exemple.fr"]').count()).toBe(0);
  });

  it('fil d’Ariane : retour à la liste', async () => {
    const { page } = await open(web.full, `/audits/${AUDIT_ID}`);
    await page
      .getByRole('navigation', { name: 'Fil d’Ariane' })
      .getByRole('link', { name: 'Audits' })
      .click();
    await page.waitForURL(`${web.full}/`);
    expect(await page.title()).toBe('Audits – A11Y Auditor');
  });

  it('audit sans nom : « Audit du <date> »', async () => {
    const { page } = await open(web.full, `/audits/${OTHER_ID}`);
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe(
      'Audit du 11 décembre 2026',
    );
  });
});

describe('erreurs (spec 5.1, §6.3)', () => {
  it('audit inconnu : 404 « Audit introuvable », lien vers la liste', async () => {
    const { page, status } = await open(web.full, '/audits/inconnu');
    expect(status).toBe(404);
    expect(await page.title()).toBe('Audit introuvable – A11Y Auditor');
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Audit introuvable');
    expect(
      await page
        .getByRole('main')
        .getByRole('link', { name: 'Liste des audits' })
        .getAttribute('href'),
    ).toBe('/');
  });

  it('adresse inconnue : 404 « Page introuvable » dans la mise en page de l’application', async () => {
    const { page, status } = await open(web.full, '/nulle-part');
    expect(status).toBe(404);
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Page introuvable');
    expect(await page.getByText(REMINDER).count()).toBe(1);
  });
});

describe('états des données (spec 5.1, §5)', () => {
  it('dossier sans base : « Aucun audit enregistré » et exemple de commande', async () => {
    const { page, status } = await open(web.noDatabase, '/');
    expect(status).toBe(200);
    const main = page.getByRole('main');
    expect(await main.getByRole('heading', { name: 'Aucun audit enregistré' }).count()).toBe(1);
    expect(await main.textContent()).toMatch(/pnpm a11y-audit .*--data/);
  });

  it('sans A11Y_DATA_DIR : « Dossier de données non configuré »', async () => {
    const { page, status } = await open(web.notConfigured, '/');
    expect(status).toBe(200);
    const main = page.getByRole('main');
    expect(
      await main.getByRole('heading', { name: 'Dossier de données non configuré' }).count(),
    ).toBe(1);
    expect(await main.textContent()).toContain('A11Y_DATA_DIR');
  });

  it('audit enregistré pendant que l’application tourne : visible sans redémarrage', async () => {
    const repository = openSqliteAuditRepository(join(web.dataDir, 'audits.db'));
    try {
      await repository.saveAudit({
        id: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d',
        name: 'Ajouté à chaud',
        audit: sampleAuditFixture(referential),
        info: reportInfoFixture(referential),
        artifacts: createMemoryArtifactStore(),
      });
    } finally {
      repository.close();
    }
    const { page } = await open(web.full, '/');
    expect(await page.getByRole('link', { name: 'Ajouté à chaud' }).count()).toBe(1);
  });
});

/** Constats `certain` d'un écran passé au moteur de l'outil (aucun attendu). */
const DETECTORS = () => [
  createAxeDetector(),
  createHtmlChecksDetector(),
  createNuHtmlDetector(),
  createKeyboardDetector(),
  createSkipLinkDetector(),
  createFocusVisibleDetector(),
  createReflowDetector(),
  createTextZoomDetector(),
  createTextSpacingDetector(),
  createOrientationDetector(),
];

const describeFinding = (f: Finding) =>
  `${f.criterion} ${f.ruleId} : ${f.message} (${JSON.stringify(f.evidence[0])})`;

describe('accessibilité de l’application, vue par l’outil (spec 5.1, §9)', () => {
  const screens: [string, string, string][] = [
    ['liste', web.full, '/'],
    ['vue d’ensemble', web.full, `/audits/${AUDIT_ID}`],
    ['aucun audit', web.noDatabase, '/'],
    ['non configuré', web.notConfigured, '/'],
  ];

  it.each(screens)('%s : aucun constat « certain »', async (name, base, path) => {
    const { context } = await appContext(base);
    const result = await auditPage(context, new URL(path, base).href, {
      detectors: DETECTORS(),
      referential,
    });
    if (!result.ok) throw new Error(`${name} : ${result.error.message}`);
    const failed = result.runs.filter((run) => run.outcome === 'failed');
    expect(failed.map((run) => run.detector)).toEqual([]);
    const findings = result.runs.flatMap((run) =>
      run.outcome === 'succeeded' ? run.result.findings : [],
    );
    const review = findings.filter((f) => f.level !== 'certain').map(describeFinding);
    if (review.length > 0) console.info(`[${name}] constats à examiner :\n${review.join('\n')}`);
    expect(findings.filter((f) => f.level === 'certain').map(describeFinding)).toEqual([]);
  });

  it('404 (non auditable par le collecteur) : aucune violation axe hors bonnes pratiques', async () => {
    const { page } = await open(web.full, '/audits/inconnu');
    const results = await runAxe(page);
    const violations = results.violations
      .filter((rule) => !rule.tags.some((tag) => tag === 'best-practice' || tag === 'experimental'))
      .map((rule) => `${rule.id} : ${rule.nodes.map((node) => node.target.join(' ')).join(', ')}`);
    expect(violations).toEqual([]);
  });
});
