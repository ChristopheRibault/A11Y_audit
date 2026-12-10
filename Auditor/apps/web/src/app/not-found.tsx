import type { Metadata } from 'next';
import { PageTitle } from '../ui/index.ts';

export const metadata: Metadata = { title: { absolute: 'Page introuvable – A11Y Auditor' } };

/** Adresse inconnue de l'application. */
export default function NotFound() {
  return (
    <>
      <PageTitle>Page introuvable</PageTitle>
      <p>Cette adresse ne correspond à aucun écran de l’application.</p>
      <p>
        <a href="/">Liste des audits</a>
      </p>
    </>
  );
}
