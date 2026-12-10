import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getDataState } from '../../../server/context.ts';
import {
  AuditNotFoundError,
  getAuditOverview,
  type AuditOverview,
  type StatusCount,
} from '../../../server/services/index.ts';
import { Breadcrumb, DataTable, PageTitle, StatusTag } from '../../../ui/index.ts';
import { DataStateNotice } from '../../_components/DataStateNotice.tsx';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ id: string }>;
}

/** Vue d'ensemble, ou `null` si la base n'est pas prête ; 404 si l'audit est inconnu. */
function loadOverview(id: string): AuditOverview | null {
  const state = getDataState();
  if (state.kind !== 'ready') return null;
  try {
    return getAuditOverview(state.context, id);
  } catch (error) {
    if (error instanceof AuditNotFoundError) notFound();
    throw error;
  }
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const state = getDataState();
  if (state.kind !== 'ready') return { title: 'Audit' };
  try {
    return { title: getAuditOverview(state.context, id).title };
  } catch (error) {
    if (error instanceof AuditNotFoundError) return { title: 'Audit introuvable' };
    throw error;
  }
}

/** Vue d'ensemble d'un audit (spec 5.1, §6.2). */
export default async function AuditPage({ params }: Props) {
  const { id } = await params;
  const state = getDataState();
  if (state.kind !== 'ready') {
    return (
      <>
        <PageTitle>Audit</PageTitle>
        <DataStateNotice state={state} />
      </>
    );
  }
  const audit = loadOverview(id);
  if (audit === null) notFound();
  return (
    <>
      <Breadcrumb items={[{ label: 'Audits', href: '/' }, { label: audit.title }]} />
      <PageTitle>{audit.title}</PageTitle>
      <section aria-labelledby="informations">
        <h2 id="informations">Informations</h2>
        <dl>
          <dt>Date</dt>
          <dd>{audit.dateLabel}</dd>
          <dt>Référentiel</dt>
          <dd>RGAA {audit.rgaaVersion}</dd>
          <dt>Moteur</dt>
          <dd>{audit.engineLabel}</dd>
          <dt>IA</dt>
          <dd>{audit.aiLabel}</dd>
          <dt>Avancement</dt>
          <dd>{audit.progress.label}</dd>
        </dl>
      </section>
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

function StatusTable({ caption, counts }: { caption: string; counts: StatusCount[] }) {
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
function PageProposals({ counts }: { counts: StatusCount[] }) {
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
