import type { Metadata } from 'next';
import { getFlash } from '../../../server/flash.ts';
import {
  AuditNotFoundError,
  getAuditOverview,
  getAuditProgress,
  type AuditOverview,
  type StatusCount,
} from '../../../server/services/index.ts';
import { Breadcrumb, DataTable, Notice, PageTitle, StatusTag } from '../../../ui/index.ts';
import { DataStateNotice } from '../../_components/DataStateNotice.tsx';
import { loadAudit } from '../_components/load.ts';
import { postPaths, type ActionNotice } from '../_lib/form-posts.ts';
import { ProgressRegion } from './ProgressRegion.tsx';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ id: string }>;
  /** `message` : jeton du refus d'une action (lancement, arrêt…). */
  searchParams: Promise<{ message?: string | string[] }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const loaded = loadAudit((ctx) => {
    try {
      return getAuditOverview(ctx, id).title;
    } catch (error) {
      // Le titre de la page 404 est donné ici : `notFound()` dans les métadonnées le perdrait.
      if (error instanceof AuditNotFoundError) return 'Audit introuvable';
      throw error;
    }
  });
  return { title: loaded.unavailable === undefined ? loaded.value : 'Audit' };
}

/** Vue d'ensemble d'un audit selon son état (spec 5.1, §6.2 ; 5.2, §6.2). */
export default async function AuditPage({ params, searchParams }: Readonly<Props>) {
  const { id } = await params;
  const loaded = loadAudit((ctx) => ({
    audit: getAuditOverview(ctx, id),
    progress: getAuditProgress(ctx, id),
  }));
  if (loaded.unavailable !== undefined) {
    return (
      <>
        <PageTitle>Audit</PageTitle>
        <DataStateNotice state={loaded.unavailable} />
      </>
    );
  }
  const { audit, progress } = loaded.value;
  const notice = getFlash<ActionNotice>((await searchParams).message);
  const hasResults = audit.status === 'review' || audit.status === 'done';
  return (
    <>
      <Breadcrumb items={[{ label: 'Audits', href: '/' }, { label: audit.title }]} />
      <PageTitle>{audit.title}</PageTitle>
      {notice !== undefined && <ActionRefused notice={notice} />}
      <Informations audit={audit} hasResults={hasResults} />
      {audit.status === 'running' && (
        <section aria-labelledby="avancement">
          <h2 id="avancement">Avancement</h2>
          <ProgressRegion auditId={audit.id} initial={progress} />
          <p>
            <a href={`/audits/${audit.id}`}>Actualiser l’avancement</a>
          </p>
        </section>
      )}
      <Actions audit={audit} />
      {hasResults ? <Results audit={audit} /> : <PlannedPages audit={audit} />}
    </>
  );
}

/** Refus d'une action : message, et lien vers l'audit en cours qui bloque un lancement. */
function ActionRefused({ notice }: Readonly<{ notice: ActionNotice }>) {
  return (
    <Notice>
      <p>
        <strong>Action impossible : </strong>
        {notice.message}
      </p>
      {notice.runningAuditId !== null && (
        <p>
          <a href={`/audits/${notice.runningAuditId}`}>Voir l’audit en cours</a>
        </p>
      )}
    </Notice>
  );
}

function Informations({
  audit,
  hasResults,
}: Readonly<{ audit: AuditOverview; hasResults: boolean }>) {
  return (
    <section aria-labelledby="informations">
      <h2 id="informations">Informations</h2>
      <dl>
        <dt>État</dt>
        <dd data-testid="audit-status">{audit.statusLabel}</dd>
        {audit.auditor !== null && (
          <>
            <dt>Auditeur ou auditrice</dt>
            <dd>{audit.auditor}</dd>
          </>
        )}
        <dt>Date</dt>
        <dd>{audit.dateLabel}</dd>
        {audit.run !== null && (
          <>
            <dt>Dernier lancement</dt>
            <dd>{audit.run.startedLabel}</dd>
          </>
        )}
        {audit.run?.message != null && !hasResults && (
          <>
            <dt>Motif de l’interruption</dt>
            <dd>{audit.run.message}</dd>
          </>
        )}
        <dt>Référentiel</dt>
        <dd>RGAA {audit.rgaaVersion}</dd>
        {hasResults && (
          <>
            <dt>Moteur</dt>
            <dd>{audit.engineLabel}</dd>
            <dt>IA</dt>
            <dd>{audit.aiLabel}</dd>
            <dt>Avancement</dt>
            <dd>{audit.progress.label}</dd>
          </>
        )}
      </dl>
    </section>
  );
}

/** Boutons et liens selon l'état : lancer, relancer, arrêter, modifier, supprimer. */
function Actions({ audit }: Readonly<{ audit: AuditOverview }>) {
  const { actions } = audit;
  if (!actions.launch && !actions.relaunch && !actions.cancel && !actions.edit) return null;
  return (
    <section aria-labelledby="actions">
      <h2 id="actions">Actions</h2>
      {(actions.launch || actions.relaunch) && (
        <form method="post" action={postPaths.launch(audit.id)}>
          <p>
            <button type="submit">
              {actions.relaunch ? 'Relancer l’audit' : 'Lancer l’audit'}
            </button>
          </p>
        </form>
      )}
      {actions.cancel && (
        <form method="post" action={postPaths.cancel(audit.id)}>
          <p>
            <button type="submit">Arrêter l’audit</button>
          </p>
        </form>
      )}
      {(actions.edit || actions.delete) && (
        <ul>
          {actions.edit && (
            <li>
              <a href={`/audits/${audit.id}/modifier`}>Modifier</a>
            </li>
          )}
          {actions.delete && (
            <li>
              <a href={`/audits/${audit.id}/supprimer`}>Supprimer le brouillon</a>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

function PlannedPages({ audit }: Readonly<{ audit: AuditOverview }>) {
  return (
    <DataTable
      caption="Pages prévues"
      columns={[
        { key: 'id', header: 'Page' },
        { key: 'title', header: 'Titre' },
        { key: 'type', header: 'Type' },
        { key: 'url', header: 'Adresse' },
      ]}
      rows={audit.plannedPages.map((page) => ({
        key: page.id,
        header: page.id,
        cells: [page.title, page.typeLabel ?? '', page.url],
      }))}
    />
  );
}

/** Résultats d'un audit à relire (spec 5.1, §6.2). */
function Results({ audit }: Readonly<{ audit: AuditOverview }>) {
  return (
    <>
      {audit.warnings.length > 0 && (
        <section aria-labelledby="avertissements">
          <h2 id="avertissements">Avertissements de l’échantillon</h2>
          <ul>
            {audit.warnings.map((warning) => (
              <li key={warning}>{warning}</li>
            ))}
          </ul>
        </section>
      )}
      <StatusTable caption="Propositions de l’outil pour l’échantillon" counts={audit.proposals} />
      <DataTable
        caption="Pages de l’échantillon"
        columns={[
          { key: 'id', header: 'Page' },
          { key: 'title', header: 'Titre' },
          { key: 'type', header: 'Type' },
          { key: 'url', header: 'Adresse' },
          { key: 'result', header: 'Propositions' },
        ]}
        rows={audit.pages.map((page) => ({
          key: page.id,
          header: page.id,
          cells: [
            page.title,
            page.typeLabel ?? '',
            page.url,
            page.auditable ? (
              <PageProposals counts={page.proposals} />
            ) : (
              `Non auditable : ${page.failure}`
            ),
          ],
        }))}
      />
    </>
  );
}

function StatusTable({ caption, counts }: Readonly<{ caption: string; counts: StatusCount[] }>) {
  return (
    <DataTable
      caption={caption}
      columns={[
        { key: 'status', header: 'Statut proposé' },
        { key: 'count', header: 'Critères' },
      ]}
      rows={counts.map((count) => ({
        key: count.status,
        header: count.label,
        cells: [String(count.count)],
      }))}
    />
  );
}

/** Propositions d'une page : statuts présents seulement, en toutes lettres. */
function PageProposals({ counts }: Readonly<{ counts: StatusCount[] }>) {
  return (
    <ul>
      {counts
        .filter((count) => count.count > 0)
        .map((count) => (
          <li key={count.status}>
            <StatusTag status={count.status} /> {count.count}
          </li>
        ))}
    </ul>
  );
}
