import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fixtureUrl } from '@a11y-auditor/core/testing';
import { describe, expect, inject, it } from 'vitest';
import { axeViolationsOf, certainFindingsOf, open, rowsOf, type Page } from './app-helpers.ts';
import { CORRUPT_ID } from './web-fixtures.ts';

const web = inject('web');
const base = web.creation;

/** Une ligne « page » du formulaire : groupe « Page n ». */
const pageRow = (page: Page, n: number) => page.getByRole('group', { name: `Page ${n}` });

/** Remplit le formulaire (nom, auditeur, pages) sans l'envoyer. */
async function fill(
  page: Page,
  values: {
    name: string;
    auditor?: string;
    pages: { url: string; label?: string; type?: string }[];
  },
) {
  await page.getByLabel('Nom de l’audit').fill(values.name);
  if (values.auditor !== undefined)
    await page.getByLabel('Auditeur ou auditrice').fill(values.auditor);
  for (const [index, entry] of values.pages.entries()) {
    const row = pageRow(page, index + 1);
    await row.getByLabel('Adresse').fill(entry.url);
    if (entry.label !== undefined) await row.getByLabel('Libellé').fill(entry.label);
    if (entry.type !== undefined)
      await row.getByLabel('Type de page').selectOption({ label: entry.type });
  }
}

/** Crée un brouillon par le formulaire ; rend son identifiant (adresse de la vue d'ensemble). */
async function createDraft(page: Page, name: string, urls: string[]): Promise<string> {
  await page.goto(new URL('/audits/nouveau', base).href);
  await fill(page, { name, pages: urls.map((url) => ({ url })) });
  await page.getByRole('button', { name: 'Créer le brouillon' }).click();
  await page.waitForURL(/\/audits\/[0-9a-f-]{36}$/);
  return new URL(page.url()).pathname.split('/').at(-1) ?? '';
}

const status = (page: Page) => page.getByTestId('audit-status').textContent();

describe('nouvel audit : formulaire (spec 5.2, §6.1)', () => {
  it('accès depuis l’écran « Aucun audit enregistré » ; base pas encore créée', async () => {
    const { page } = await open(base, '/');
    expect(existsSync(join(web.creationDataDir, 'audits.db'))).toBe(false);
    await page.getByRole('link', { name: 'Nouvel audit' }).click();
    await page.waitForURL('**/audits/nouveau');
    expect(await page.title()).toBe('Nouvel audit – A11Y Auditor');
  });

  it('champs étiquetés, 5 lignes de pages, IA non configurée annoncée', async () => {
    const { page, status: code } = await open(base, '/audits/nouveau');
    expect(code).toBe(200);
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Nouvel audit');
    expect(await page.getByLabel('Nom de l’audit').getAttribute('required')).not.toBeNull();
    expect(await page.getByLabel('Auditeur ou auditrice').count()).toBe(1);
    expect(await page.getByRole('group', { name: /^Page \d+$/ }).count()).toBe(5);
    const first = pageRow(page, 1);
    expect(await first.getByLabel('Adresse').getAttribute('type')).toBe('url');
    expect(await first.getByLabel('Type de page').inputValue()).toBe('autre');
    expect(await page.getByText('L’IA n’est pas configurée', { exact: false }).count()).toBe(1);
    expect(await page.getByLabel('Ne pas utiliser l’IA').count()).toBe(0);
  });

  it('« Ajouter une page » : une ligne de plus, saisies conservées (sans JavaScript)', async () => {
    const { page } = await open(base, '/audits/nouveau');
    await fill(page, {
      name: 'Brouillon en cours de saisie',
      pages: [{ url: 'https://exemple.fr/' }],
    });
    await page.getByRole('button', { name: 'Ajouter une page' }).click();
    await expect.poll(() => page.getByRole('group', { name: /^Page \d+$/ }).count()).toBe(6);
    expect(await page.getByLabel('Nom de l’audit').inputValue()).toBe(
      'Brouillon en cours de saisie',
    );
    expect(await pageRow(page, 1).getByLabel('Adresse').inputValue()).toBe('https://exemple.fr/');
  });

  it('erreurs : récapitulatif en tête qui reçoit le focus, liens vers les champs, champs signalés', async () => {
    const { page } = await open(base, '/audits/nouveau');
    // Validation du navigateur contournée : c'est la validation du serveur qui est testée.
    await page.locator('form').evaluate((form) => form.setAttribute('novalidate', ''));
    await fill(page, { name: '', pages: [{ url: 'exemple.fr' }] });
    await page.getByRole('button', { name: 'Créer le brouillon' }).click();
    const summary = page.getByRole('region', { name: /Le formulaire contient 2 erreurs/ });
    await expect.poll(() => summary.count()).toBe(1);
    expect(await page.title()).toBe('Erreur : Nouvel audit – A11Y Auditor');
    // Focus posé au chargement : `autofocus` sans JavaScript, après l'hydratation sinon.
    await expect
      .poll(() =>
        summary.evaluate(
          (el) => el === document.activeElement || el.contains(document.activeElement),
        ),
      )
      .toBe(true);
    expect(
      await summary.getByRole('link', { name: 'Indiquez le nom de l’audit.' }).getAttribute('href'),
    ).toBe('#name');
    const name = page.getByLabel('Nom de l’audit');
    expect(await name.getAttribute('aria-invalid')).toBe('true');
    const describedBy = (await name.getAttribute('aria-describedby')) ?? '';
    expect(await page.locator(`[id="${describedBy}"]`).textContent()).toContain(
      'Indiquez le nom de l’audit.',
    );
    const url = pageRow(page, 1).getByLabel('Adresse');
    expect(await url.getAttribute('aria-invalid')).toBe('true');
    expect(await url.inputValue()).toBe('exemple.fr');
    expect(await axeViolationsOf(page)).toEqual([]);
  });
});

describe('brouillon : création, modification, suppression (spec 5.2, §6.2)', () => {
  it('création : base créée, vue du brouillon avec ses pages prévues et ses actions', async () => {
    const { page } = await open(base, '/audits/nouveau');
    await fill(page, {
      name: 'Fixtures du site',
      auditor: 'Camille',
      pages: [
        { url: fixtureUrl('site/accueil.html'), label: 'Accueil', type: 'Accueil' },
        { url: fixtureUrl('site/rubrique-1.html') },
      ],
    });
    await page.getByRole('button', { name: 'Créer le brouillon' }).click();
    await page.waitForURL(/\/audits\/[0-9a-f-]{36}$/);
    expect(existsSync(join(web.creationDataDir, 'audits.db'))).toBe(true);
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Fixtures du site');
    expect(await status(page)).toBe('Brouillon');
    expect(await page.getByRole('main').textContent()).toContain('Camille');
    expect((await rowsOf(page, 'Pages prévues')).map((row) => row.slice(0, 3))).toEqual([
      ['page-1', 'Accueil', 'Accueil'],
      // Type « Autre » : le formulaire enregistre toujours un type (« Autre » par défaut).
      ['page-2', fixtureUrl('site/rubrique-1.html'), 'Autre'],
    ]);
    expect(await page.getByRole('button', { name: 'Lancer l’audit' }).count()).toBe(1);
    expect(await page.getByRole('link', { name: 'Modifier' }).count()).toBe(1);
    expect(await page.getByRole('link', { name: 'Supprimer le brouillon' }).count()).toBe(1);
  });

  it('modification : formulaire prérempli, nouveau nom enregistré', async () => {
    const { page } = await open(base, '/');
    const id = await createDraft(page, 'Avant modification', [fixtureUrl('site/accueil.html')]);
    await page.getByRole('link', { name: 'Modifier' }).click();
    await page.waitForURL(`**/audits/${id}/modifier`);
    expect(await page.title()).toBe('Modifier « Avant modification » – A11Y Auditor');
    expect(await pageRow(page, 1).getByLabel('Adresse').inputValue()).toBe(
      fixtureUrl('site/accueil.html'),
    );
    await page.getByLabel('Nom de l’audit').fill('Après modification');
    await page.getByRole('button', { name: 'Enregistrer' }).click();
    await page.waitForURL(`**/audits/${id}`);
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe('Après modification');
  });

  it('suppression : page de confirmation, puis retour à la liste sans le brouillon', async () => {
    const { page } = await open(base, '/');
    const id = await createDraft(page, 'À supprimer', [fixtureUrl('site/accueil.html')]);
    await page.getByRole('link', { name: 'Supprimer le brouillon' }).click();
    await page.waitForURL(`**/audits/${id}/supprimer`);
    expect(await page.getByRole('heading', { level: 1 }).textContent()).toBe(
      'Supprimer le brouillon « À supprimer » ?',
    );
    expect(await page.getByRole('link', { name: 'Annuler' }).getAttribute('href')).toBe(
      `/audits/${id}`,
    );
    await page.getByRole('button', { name: 'Supprimer définitivement' }).click();
    await page.waitForURL(`${base}/`);
    expect(await page.getByRole('link', { name: 'À supprimer' }).count()).toBe(0);
  });

  it('liste : colonne « État », brouillons avec leurs pages prévues', async () => {
    const { page } = await open(base, '/');
    expect(await page.getByRole('link', { name: 'Nouvel audit' }).count()).toBe(1);
    const rows = await rowsOf(page, 'Audits enregistrés');
    const draft = rows.find((row) => row[0] === 'Fixtures du site');
    expect(draft).toEqual([
      'Fixtures du site',
      expect.stringMatching(/^\d+ \S+ \d{4} à \d{2}:\d{2}$/),
      '2 pages prévues',
      '—',
      'Brouillon',
    ]);
  });
});

describe('lancement du moteur (spec 5.2, §5 et §6.3)', () => {
  it('lancement : en cours, avancement annoncé, puis à relire avec les propositions', async () => {
    const { page } = await open(base, '/');
    await page.getByRole('link', { name: 'Fixtures du site' }).click();
    await page.getByRole('button', { name: 'Lancer l’audit' }).click();
    await expect.poll(() => status(page)).toBe('En cours');
    const progress = page.getByRole('status');
    expect(await progress.count()).toBe(1);
    expect(await page.getByRole('link', { name: 'Actualiser l’avancement' }).count()).toBe(1);
    expect(await page.getByRole('button', { name: 'Arrêter l’audit' }).count()).toBe(1);
    // Mise à jour en direct (composant client) jusqu'à la fin.
    await expect
      .poll(() => progress.textContent(), { timeout: 150_000, interval: 1_000 })
      .toContain('Audit terminé : résultats disponibles.');
    await page.getByRole('link', { name: 'Afficher les résultats' }).click();
    await expect.poll(() => status(page)).toBe('À relire');
    const proposals = await rowsOf(page, 'Propositions de l’outil pour l’échantillon');
    expect(proposals.reduce((sum, row) => sum + Number(row[1]), 0)).toBe(106);
    expect((await rowsOf(page, 'Pages de l’échantillon')).map((row) => row[0])).toEqual([
      'page-1',
      'page-2',
    ]);
  }, 180_000);

  it('route d’avancement : JSON de l’état ; audit inconnu : 404', async () => {
    const { page } = await open(base, '/');
    await page.getByRole('link', { name: 'Fixtures du site' }).click();
    const id = new URL(page.url()).pathname.split('/').at(-1) ?? '';
    const response = await page.request.get(new URL(`/audits/${id}/avancement`, base).href);
    expect(response.status()).toBe(200);
    expect(response.headers()['cache-control']).toContain('no-store');
    expect(await response.json()).toMatchObject({
      status: 'review',
      statusLabel: 'À relire',
      finished: true,
    });
    const unknown = await page.request.get(
      new URL('/audits/7a6b5c4d-3e2f-4a1b-9c8d-7e6f5a4b3c2d/avancement', base).href,
    );
    expect(unknown.status()).toBe(404);
  });

  it('arrêt : interrompu avec son message ; relance et modification proposées', async () => {
    const { page } = await open(base, '/');
    await createDraft(page, 'À arrêter', [
      fixtureUrl('site/accueil.html'),
      fixtureUrl('site/rubrique-1.html'),
      fixtureUrl('site/rubrique-2.html'),
    ]);
    await page.getByRole('button', { name: 'Lancer l’audit' }).click();
    await expect.poll(() => status(page)).toBe('En cours');
    await page.getByRole('button', { name: 'Arrêter l’audit' }).click();
    await expect
      .poll(
        async () => {
          await page.reload();
          return status(page);
        },
        { timeout: 30_000, interval: 1_000 },
      )
      .toBe('Interrompu');
    expect(await page.getByRole('main').textContent()).toContain(
      'Arrêté à la demande de l’auditeur.',
    );
    expect(await page.getByRole('button', { name: 'Relancer l’audit' }).count()).toBe(1);
    expect(await page.getByRole('link', { name: 'Modifier' }).count()).toBe(1);
    expect(await page.getByRole('link', { name: 'Supprimer le brouillon' }).count()).toBe(0);
  }, 60_000);
});

describe('base corrompue pendant la lecture d’un audit (spec 5.2, §6.4)', () => {
  it('écran « Base d’audits illisible » qui cite le message', async () => {
    const { page } = await open(web.corrupt, `/audits/${CORRUPT_ID}`);
    const main = page.getByRole('main');
    expect(await main.getByRole('heading', { name: 'Base d’audits illisible' }).count()).toBe(1);
    expect(await main.textContent()).toContain('version du RGAA inconnue : 9.9.');
  });
});

describe('accessibilité des nouveaux écrans, vue par l’outil (spec 5.2, §10)', () => {
  it('formulaire vierge : aucun constat « certain »', async () => {
    expect(await certainFindingsOf('nouvel audit', base, '/audits/nouveau')).toEqual([]);
  });

  it('brouillon, modification, confirmation de suppression, interrompu : aucun constat « certain »', async () => {
    const { page } = await open(base, '/');
    const draft = await createDraft(page, 'Écrans du brouillon', [fixtureUrl('site/accueil.html')]);
    for (const [name, path] of [
      ['brouillon', `/audits/${draft}`],
      ['modifier', `/audits/${draft}/modifier`],
      ['supprimer', `/audits/${draft}/supprimer`],
    ] as const) {
      expect(await certainFindingsOf(name, base, path)).toEqual([]);
    }
    await page.goto(new URL('/', base).href);
    await page.getByRole('link', { name: 'À arrêter' }).click();
    const interrupted = new URL(page.url()).pathname;
    expect(await certainFindingsOf('interrompu', base, interrupted)).toEqual([]);
  }, 180_000);
});
