import type { Metadata } from 'next';
import { aiConfigured, getDataState } from '../../../server/context.ts';
import { Breadcrumb, PageTitle } from '../../../ui/index.ts';
import { DataStateNotice } from '../../_components/DataStateNotice.tsx';
import { AuditForm } from '../_components/AuditForm.tsx';
import { formStateFrom, formTitle, type FormSearchParams } from '../_components/form-state.ts';
import { postPaths } from '../_lib/form-posts.ts';

export const dynamic = 'force-dynamic';

interface Props {
  searchParams: Promise<FormSearchParams>;
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  return { title: formTitle('Nouvel audit', await searchParams) };
}

/** Nouvel audit (spec 5.2, §6.1) : la base est créée au premier brouillon. */
export default async function NewAuditPage({ searchParams }: Readonly<Props>) {
  const state = getDataState();
  const { fields, errors, rows } = formStateFrom(await searchParams);
  return (
    <>
      <Breadcrumb items={[{ label: 'Audits', href: '/' }, { label: 'Nouvel audit' }]} />
      <PageTitle>Nouvel audit</PageTitle>
      {state.kind === 'not-configured' || state.kind === 'error' ? (
        <DataStateNotice state={state} />
      ) : (
        <AuditForm
          fields={fields}
          rows={rows}
          errors={errors}
          aiAvailable={
            state.kind === 'ready' ? state.context.aiAvailable : aiConfigured(process.env)
          }
          submitLabel="Créer le brouillon"
          action={postPaths.create}
        />
      )}
    </>
  );
}
