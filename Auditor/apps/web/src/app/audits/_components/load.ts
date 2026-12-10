import { notFound } from 'next/navigation';
import { StoreCorruptError } from '@a11y-auditor/core/store';
import { getDataState, type DataState, type ServiceContext } from '../../../server/context.ts';
import { AuditNotFoundError } from '../../../server/services/index.ts';

/** Écran à afficher à la place de l'audit : base absente, non configurée ou illisible. */
export type Unavailable = Exclude<DataState, { kind: 'ready' }>;

/**
 * Lecture d'un audit par un service : base pas prête ou illisible → écran d'explication
 * (`{ unavailable }`) ; audit inconnu → 404.
 */
export function loadAudit<T>(
  read: (ctx: ServiceContext) => T,
): { value: T; unavailable?: never } | { unavailable: Unavailable } {
  const state = getDataState();
  if (state.kind !== 'ready') return { unavailable: state };
  try {
    return { value: read(state.context) };
  } catch (error) {
    if (error instanceof AuditNotFoundError) notFound();
    // Base modifiée hors de l'outil : le message est affiché (Next masque celui des erreurs).
    if (error instanceof StoreCorruptError) {
      return { unavailable: { kind: 'error', message: error.message } };
    }
    throw error;
  }
}
