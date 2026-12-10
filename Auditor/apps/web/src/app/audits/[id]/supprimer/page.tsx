import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getAuditOverview } from '../../../../server/services/index.ts';
import { Breadcrumb, PageTitle } from '../../../../ui/index.ts';
import { DataStateNotice } from '../../../_components/DataStateNotice.tsx';
import { loadAudit } from '../../_components/load.ts';
import { postPaths } from '../../_lib/form-posts.ts';

export const dynamic = 'force-dynamic';

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const loaded = loadAudit((ctx) => getAuditOverview(ctx, id).title);
  return {
    title:
      loaded.unavailable === undefined
        ? `Supprimer le brouillon « ${loaded.value} »`
        : 'Supprimer le brouillon',
  };
}

/** Confirmation de la suppression d'un brouillon (spec 5.2, §6.2) : page, pas de boîte de dialogue. */
export default async function DeleteAuditPage({ params }: Readonly<Props>) {
  const { id } = await params;
  const loaded = loadAudit((ctx) => getAuditOverview(ctx, id));
  if (loaded.unavailable !== undefined) {
    return (
      <>
        <PageTitle>Supprimer le brouillon</PageTitle>
        <DataStateNotice state={loaded.unavailable} />
      </>
    );
  }
  const audit = loaded.value;
  if (!audit.actions.delete) redirect(`/audits/${id}`);
  return (
    <>
      <Breadcrumb
        items={[
          { label: 'Audits', href: '/' },
          { label: audit.title, href: `/audits/${id}` },
          { label: 'Supprimer' },
        ]}
      />
      <PageTitle>Supprimer le brouillon « {audit.title} » ?</PageTitle>
      <p>Le brouillon et ses pages prévues seront supprimés. Cette action est définitive.</p>
      <form method="post" action={postPaths.delete(id)}>
        <p>
          <button type="submit">Supprimer définitivement</button>{' '}
          <a href={`/audits/${id}`}>Annuler</a>
        </p>
      </form>
    </>
  );
}
