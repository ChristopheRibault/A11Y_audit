import {
  createMemoryArtifactStore,
  loadRgaaReferential,
  openSqliteAuditRepository,
  type AuditRepository,
} from '@a11y-auditor/core/store';
import { reportInfoFixture, sampleAuditFixture } from '@a11y-auditor/core/testing/unit';
import { describe, expect, it, onTestFinished } from 'vitest';
import { testContext } from '../testing.ts';
import type { AuditFormFields } from './audit-form.ts';
import { AUDIT_STATUS_LABELS, AuditNotFoundError, getAuditOverview, listAudits } from './audits.ts';
import {
  AuditActionError,
  CANCEL_MESSAGE,
  cancelAudit,
  createAudit,
  deleteAudit,
  getAuditProgress,
  getEditForm,
  launchAudit,
  updateAudit,
} from './drafts.ts';

const referential = loadRgaaReferential('4.1.2');
const FIRST_ID = '00000000-0000-4000-8000-000000000001';
const SECOND_ID = '00000000-0000-4000-8000-000000000002';
const CLI_ID = '6f1c3b9e-1d2a-4c55-9a0e-1f2e3d4c5b6a';

function form(overrides: Partial<AuditFormFields> = {}): AuditFormFields {
  return {
    name: 'Médiathèque des Tilleuls',
    auditor: 'Camille',
    noAi: false,
    pages: [
      { url: 'https://exemple.fr/', label: 'Accueil', type: 'accueil' },
      { url: 'https://exemple.fr/contact', label: '', type: 'contact' },
      { url: '', label: '', type: 'autre' },
    ],
    ...overrides,
  };
}

/** Base en mémoire, horloge réglable, exécuteur factice. */
function setup() {
  let current = new Date('2026-12-10T12:00:00.000Z');
  const repository: AuditRepository = openSqliteAuditRepository(':memory:', {
    now: () => current,
  });
  onTestFinished(() => repository.close());
  const ctx = testContext(repository);
  const advance = (ms: number) => void (current = new Date(current.getTime() + ms));
  const created = (fields = form()) => {
    const result = createAudit(ctx, fields);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    return result.id;
  };
  const cliAudit = () =>
    repository.saveAudit({
      id: CLI_ID,
      name: 'Par la CLI',
      audit: sampleAuditFixture(referential),
      info: reportInfoFixture(referential),
      artifacts: createMemoryArtifactStore(),
    });
  return { ctx, repository, advance, created, cliAudit };
}

describe('libellés des états (spec 5.2, §4)', () => {
  it('cinq états', () => {
    expect(AUDIT_STATUS_LABELS).toEqual({
      draft: 'Brouillon',
      running: 'En cours',
      interrupted: 'Interrompu',
      review: 'À relire',
      done: 'Terminé',
    });
  });
});

describe('createAudit, updateAudit, deleteAudit (spec 5.2, §6.1)', () => {
  it('création : brouillon enregistré avec le moteur de l’application', () => {
    const { ctx, repository } = setup();
    expect(createAudit(ctx, form())).toEqual({ ok: true, id: FIRST_ID });
    expect(repository.getAudit(FIRST_ID)).toMatchObject({
      status: 'draft',
      name: 'Médiathèque des Tilleuls',
      auditor: 'Camille',
      useAi: true,
      engine: { name: '@a11y-auditor/core', version: '0.0.0' },
      plan: {
        pages: [
          { url: 'https://exemple.fr/', label: 'Accueil', type: 'accueil' },
          { url: 'https://exemple.fr/contact', type: 'contact' },
        ],
      },
    });
  });

  it('formulaire invalide : erreurs, rien d’enregistré', () => {
    const { ctx, repository } = setup();
    expect(createAudit(ctx, form({ name: '' }))).toEqual({
      ok: false,
      errors: [{ fieldId: 'name', message: 'Indiquez le nom de l’audit.' }],
    });
    expect(repository.listAudits()).toEqual([]);
  });

  it('modification d’un brouillon ; erreurs du formulaire rendues', () => {
    const { ctx, repository, created } = setup();
    const id = created();
    expect(updateAudit(ctx, id, form({ name: 'Renommé', noAi: true }))).toEqual({ ok: true, id });
    expect(repository.getAudit(id)).toMatchObject({ name: 'Renommé', useAi: false });
    expect(updateAudit(ctx, id, form({ name: '' }))).toMatchObject({ ok: false });
  });

  it('suppression d’un brouillon', () => {
    const { ctx, repository, created } = setup();
    const id = created();
    deleteAudit(ctx, id);
    expect(repository.getAudit(id)).toBeNull();
  });

  it('audit inconnu : AuditNotFoundError', () => {
    const { ctx } = setup();
    expect(() => updateAudit(ctx, FIRST_ID, form())).toThrow(AuditNotFoundError);
    expect(() => deleteAudit(ctx, FIRST_ID)).toThrow(AuditNotFoundError);
    expect(() => launchAudit(ctx, FIRST_ID)).toThrow(AuditNotFoundError);
    expect(() => getAuditProgress(ctx, FIRST_ID)).toThrow(AuditNotFoundError);
  });

  it('audit à relire : ni modifiable ni supprimable (messages en français)', async () => {
    const { ctx, cliAudit } = setup();
    await cliAudit();
    expect(() => updateAudit(ctx, CLI_ID, form())).toThrow(
      new AuditActionError('Cet audit ne peut plus être modifié : il a été lancé.'),
    );
    expect(() => deleteAudit(ctx, CLI_ID)).toThrow(
      new AuditActionError('Seul un brouillon peut être supprimé.'),
    );
  });
});

describe('getEditForm (écran « Modifier »)', () => {
  it('brouillon : titre, modifiable, champs préremplis ; à relire : non modifiable ; inconnu : 404', async () => {
    const { ctx, created, cliAudit } = setup();
    const id = created(form({ noAi: true }));
    expect(getEditForm(ctx, id)).toMatchObject({
      title: 'Médiathèque des Tilleuls',
      editable: true,
      fields: { name: 'Médiathèque des Tilleuls', auditor: 'Camille', noAi: true },
    });
    expect(getEditForm(ctx, id).fields.pages).toHaveLength(5);
    await cliAudit();
    expect(getEditForm(ctx, CLI_ID)).toMatchObject({ title: 'Par la CLI', editable: false });
    expect(() => getEditForm(ctx, FIRST_ID.replace('1', '9'))).toThrow(AuditNotFoundError);
  });

  it('lancement sans nouvelles depuis 2 minutes : interrompu, donc modifiable', () => {
    const { ctx, advance, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    expect(getEditForm(ctx, id).editable).toBe(false);
    advance(120_001);
    expect(getEditForm(ctx, id).editable).toBe(true);
  });
});

describe('launchAudit (spec 5.2, §5)', () => {
  it('processus lancé, audit en cours avec le pid du processus', () => {
    const { ctx, repository, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    expect(ctx.jobRunner.started).toEqual([id]);
    expect(repository.getAudit(id)?.status).toBe('running');
    expect(repository.getRun(id)).toMatchObject({ pid: 1000, outcome: 'running', total: 2 });
  });

  it('déjà lancé (double clic) : refus, un seul processus', () => {
    const { ctx, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    expect(() => launchAudit(ctx, id)).toThrow(new AuditActionError('Cet audit a déjà été lancé.'));
    expect(ctx.jobRunner.started).toEqual([id]);
  });

  it('un autre audit en cours : refus qui le nomme, rien de lancé', () => {
    const { ctx, repository, created } = setup();
    const first = created();
    const second = created(form({ name: 'Autre site' }));
    launchAudit(ctx, first);
    let error: unknown;
    try {
      launchAudit(ctx, second);
    } catch (caught) {
      error = caught;
    }
    // L'erreur nomme l'audit en cours et garde son identifiant (lien vers lui).
    expect(error).toEqual(
      new AuditActionError('Un audit est déjà en cours : Médiathèque des Tilleuls.', first),
    );
    expect(ctx.jobRunner.started).toEqual([first]);
    expect(repository.getAudit(second)?.status).toBe('draft');
  });

  it('processus impossible à lancer : message, audit resté en brouillon', () => {
    const { ctx, repository, created } = setup();
    const id = created();
    ctx.jobRunner.failNextStart('spawn ENOENT');
    expect(() => launchAudit(ctx, id)).toThrow(
      new AuditActionError('Impossible de lancer le moteur : spawn ENOENT'),
    );
    expect(repository.getAudit(id)?.status).toBe('draft');
  });

  it('audit interrompu : relance (deuxième lancement)', () => {
    const { ctx, repository, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    repository.failRun(id, { message: 'Échec' });
    launchAudit(ctx, id);
    expect(repository.getRun(id)).toMatchObject({ number: 2, pid: 1001 });
  });

  it('audit à relire : refus', async () => {
    const { ctx, cliAudit } = setup();
    await cliAudit();
    expect(() => launchAudit(ctx, CLI_ID)).toThrow(
      new AuditActionError('Cet audit a déjà été lancé.'),
    );
  });
});

describe('cancelAudit (spec 5.2, §5.1)', () => {
  it('arrêt enregistré tout de suite, puis signal au processus (qui ferme son navigateur)', () => {
    // Un processus qui démarre ne capte pas encore le signal : il serait tué sans rien enregistrer.
    const { ctx, repository, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    cancelAudit(ctx, id);
    expect(ctx.jobRunner.cancelled).toEqual([1000]);
    expect(repository.getAudit(id)?.status).toBe('interrupted');
    expect(repository.getRun(id)).toMatchObject({ outcome: 'cancelled', message: CANCEL_MESSAGE });
  });

  it('processus disparu : audit interrompu tout de suite, lancement « arrêté »', () => {
    const { ctx, repository, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    ctx.jobRunner.alive.clear();
    cancelAudit(ctx, id);
    expect(repository.getAudit(id)?.status).toBe('interrupted');
    expect(repository.getRun(id)).toMatchObject({ outcome: 'cancelled', message: CANCEL_MESSAGE });
    expect(CANCEL_MESSAGE).toBe('Arrêté à la demande de l’auditeur.');
  });

  it('audit pas en cours : refus', () => {
    const { ctx, created } = setup();
    const id = created();
    expect(() => cancelAudit(ctx, id)).toThrow(
      new AuditActionError('Cet audit n’est pas en cours.'),
    );
  });
});

describe('getAuditProgress (spec 5.2, §6.3)', () => {
  it('démarrage, puis page en cours', () => {
    const { ctx, repository, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    expect(getAuditProgress(ctx, id)).toEqual({
      status: 'running',
      statusLabel: 'En cours',
      position: 0,
      total: 2,
      url: null,
      label: 'Démarrage…',
      finished: false,
    });
    repository.heartbeat(id, { position: 2, total: 2, url: 'https://exemple.fr/contact' });
    expect(getAuditProgress(ctx, id)).toMatchObject({
      position: 2,
      label: 'Page 2 sur 2 : https://exemple.fr/contact',
      finished: false,
    });
  });

  it('fin normale : « Audit terminé : résultats disponibles. »', async () => {
    const { ctx, repository, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    await repository.completeRun(id, {
      audit: sampleAuditFixture(referential),
      info: reportInfoFixture(referential),
      artifacts: createMemoryArtifactStore(),
    });
    expect(getAuditProgress(ctx, id)).toMatchObject({
      status: 'review',
      statusLabel: 'À relire',
      label: 'Audit terminé : résultats disponibles.',
      finished: true,
    });
  });

  it('échec : message ; processus muet depuis plus de 2 minutes : interrompu à la lecture', () => {
    const { ctx, repository, advance, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    advance(120_001);
    expect(getAuditProgress(ctx, id)).toMatchObject({
      status: 'interrupted',
      label: 'Le processus de l’audit s’est arrêté sans prévenir.',
      finished: true,
    });
    expect(repository.getRun(id)?.outcome).toBe('failed');
  });

  it('brouillon : aucun lancement', () => {
    const { ctx, created } = setup();
    const id = created();
    expect(getAuditProgress(ctx, id)).toEqual({
      status: 'draft',
      statusLabel: 'Brouillon',
      position: 0,
      total: 0,
      url: null,
      label: 'Audit pas encore lancé.',
      finished: false,
    });
  });
});

describe('liste et vue d’ensemble selon l’état (spec 5.2, §6.2)', () => {
  it('liste : libellé de l’état, pages prévues, avancement « — » sans résultats', () => {
    const { ctx, created } = setup();
    const id = created();
    expect(listAudits(ctx)[0]).toMatchObject({
      id,
      statusLabel: 'Brouillon',
      pagesLabel: '2 pages prévues',
      progress: { decided: 0, total: 0, label: '—' },
    });
  });

  it('liste : un audit lancé depuis plus de 2 minutes sans nouvelles y apparaît interrompu', () => {
    const { ctx, advance, created } = setup();
    const id = created(form({ pages: [{ url: 'https://exemple.fr/', label: '', type: 'autre' }] }));
    launchAudit(ctx, id);
    expect(listAudits(ctx)[0]).toMatchObject({
      statusLabel: 'En cours',
      pagesLabel: '1 page prévue',
    });
    advance(120_001);
    expect(listAudits(ctx)[0]?.statusLabel).toBe('Interrompu');
  });

  it('brouillon : pages prévues, auditeur, actions lancer, modifier, supprimer', () => {
    const { ctx, created } = setup();
    const id = created();
    expect(getAuditOverview(ctx, id)).toMatchObject({
      status: 'draft',
      statusLabel: 'Brouillon',
      auditor: 'Camille',
      run: null,
      pages: [],
      plannedPages: [
        { id: 'page-1', title: 'Accueil', url: 'https://exemple.fr/', typeLabel: 'Accueil' },
        {
          id: 'page-2',
          title: 'https://exemple.fr/contact',
          url: 'https://exemple.fr/contact',
          typeLabel: 'Contact',
        },
      ],
      actions: { launch: true, relaunch: false, edit: true, delete: true, cancel: false },
    });
  });

  it('en cours : arrêter seulement ; date du lancement', () => {
    const { ctx, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    expect(getAuditOverview(ctx, id)).toMatchObject({
      statusLabel: 'En cours',
      run: { startedLabel: '10 décembre 2026 à 13:00', message: null },
      actions: { launch: false, relaunch: false, edit: false, delete: false, cancel: true },
    });
  });

  it('interrompu : message, relancer et modifier', () => {
    const { ctx, repository, created } = setup();
    const id = created();
    launchAudit(ctx, id);
    repository.failRun(id, { message: 'Chromium introuvable' });
    expect(getAuditOverview(ctx, id)).toMatchObject({
      statusLabel: 'Interrompu',
      run: { message: 'Chromium introuvable' },
      actions: { launch: false, relaunch: true, edit: true, delete: false, cancel: false },
    });
  });

  it('à relire : aucune action de lancement ; pages auditées, plus de pages prévues', async () => {
    const { ctx, cliAudit } = setup();
    await cliAudit();
    const overview = getAuditOverview(ctx, CLI_ID);
    expect(overview).toMatchObject({
      statusLabel: 'À relire',
      auditor: null,
      plannedPages: [],
      actions: { launch: false, relaunch: false, edit: false, delete: false, cancel: false },
    });
    expect(overview.pages).toHaveLength(3);
  });

  it('identifiants tirés par le contexte : un par création', () => {
    const { created } = setup();
    expect([created(), created()]).toEqual([FIRST_ID, SECOND_ID]);
  });
});
