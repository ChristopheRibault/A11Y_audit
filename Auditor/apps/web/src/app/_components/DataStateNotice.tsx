import type { DataState } from '../../server/context.ts';
import { EmptyState } from '../../ui/index.ts';

/** Création d'un audit (spec 5.2, §6.1). */
export const NEW_AUDIT_HREF = '/audits/nouveau';

/** Écran des états sans base lisible (spec 5.1, §5). */
export function DataStateNotice({
  state,
}: Readonly<{ state: Exclude<DataState, { kind: 'ready' }> }>) {
  switch (state.kind) {
    case 'not-configured':
      return (
        <EmptyState title="Dossier de données non configuré">
          <p>
            L’application lit les audits dans le dossier donné par la variable d’environnement{' '}
            <code>A11Y_DATA_DIR</code> (fichier <code>.env</code> à la racine du projet, ou
            environnement du terminal). Indiquez-y le dossier passé à la CLI par <code>--data</code>
            , puis relancez l’application :
          </p>
          <pre>
            <code>A11Y_DATA_DIR=~/audits pnpm web</code>
          </pre>
        </EmptyState>
      );
    case 'no-database':
      return (
        <EmptyState title="Aucun audit enregistré">
          <p>
            Le dossier de données <code>{state.dataDir}</code> ne contient pas encore de base. Créez
            un audit ici (<a href={NEW_AUDIT_HREF}>Nouvel audit</a>) : la base sera créée avec lui.
            Ou lancez un audit avec la CLI pour l’enregistrer :
          </p>
          <pre>
            <code>pnpm a11y-audit https://exemple.fr/ --data {state.dataDir}</code>
          </pre>
        </EmptyState>
      );
    case 'error':
      return (
        <EmptyState title="Base d’audits illisible">
          <p>{state.message}</p>
        </EmptyState>
      );
  }
}
