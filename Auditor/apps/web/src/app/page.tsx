import type { Metadata } from 'next';
import { getDataState } from '../server/context.ts';
import { listAudits } from '../server/services/index.ts';
import { DataTable, EmptyState, PageTitle } from '../ui/index.ts';
import { DataStateNotice } from './_components/DataStateNotice.tsx';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: { absolute: 'Audits – A11Y Auditor' } };

/** Liste des audits (spec 5.1, §6.1). */
export default function AuditsPage() {
  const state = getDataState();
  return (
    <>
      <PageTitle>Audits</PageTitle>
      {state.kind === 'ready' ? (
        <AuditList audits={listAudits(state.context)} />
      ) : (
        <DataStateNotice state={state} />
      )}
    </>
  );
}

function AuditList({ audits }: { audits: ReturnType<typeof listAudits> }) {
  if (audits.length === 0) {
    return (
      <EmptyState title="Aucun audit enregistré">
        <p>
          Lancez un audit avec la CLI et l’option <code>--data</code> pour l’enregistrer ici.
        </p>
      </EmptyState>
    );
  }
  return (
    <DataTable
      caption="Audits enregistrés"
      columns={[
        { key: 'title', header: 'Audit' },
        { key: 'date', header: 'Date' },
        { key: 'pages', header: 'Pages' },
        { key: 'progress', header: 'Avancement' },
        { key: 'status', header: 'État' },
      ]}
      rows={audits.map((audit) => ({
        key: audit.id,
        header: <a href={audit.href}>{audit.title}</a>,
        cells: [audit.dateLabel, audit.pagesLabel, audit.progress.label, audit.statusLabel],
      }))}
    />
  );
}
