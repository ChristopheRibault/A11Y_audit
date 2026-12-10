import { PageTitle } from '../../../ui/index.ts';

/** Audit inconnu (spec 5.1, §6.3). Titre du document : `generateMetadata` de la page. */
export default function AuditNotFound() {
  return (
    <>
      <PageTitle>Audit introuvable</PageTitle>
      <p>
        Cet audit n’existe pas dans la base, ou il a été enregistré dans un autre dossier de
        données.
      </p>
      <p>
        <a href="/">Liste des audits</a>
      </p>
    </>
  );
}
