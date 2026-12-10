'use client';

import { useEffect, useState } from 'react';

/** Avancement affiché ; reçu de la route `avancement`. */
export interface ProgressView {
  status: string;
  label: string;
  finished: boolean;
}

const POLL_MS = 3000;

/**
 * Avancement en direct (spec 5.2, §6.3), seul JavaScript propre à l'application avec la mise au point
 * du récapitulatif d'erreurs : interroge l'avancement toutes les 3 s tant que l'audit tourne. Région
 * `status` (annonce polie) : son texte ne change qu'à chaque page et à la fin.
 */
export function ProgressRegion({
  auditId,
  initial,
}: Readonly<{ auditId: string; initial: ProgressView }>) {
  const [progress, setProgress] = useState(initial);

  useEffect(() => {
    if (progress.finished) return undefined;
    const poll = async () => {
      const response = await fetch(`/audits/${auditId}/avancement`, { cache: 'no-store' });
      if (!response.ok) return;
      const next = (await response.json()) as ProgressView;
      setProgress((current) =>
        current.label === next.label && current.finished === next.finished
          ? current
          : { status: next.status, label: next.label, finished: next.finished },
      );
    };
    const timer = setInterval(() => {
      // Réseau coupé : on réessaie à l'interrogation suivante.
      poll().catch(() => undefined);
    }, POLL_MS);
    return () => {
      clearInterval(timer);
    };
  }, [auditId, progress.finished]);

  return (
    <div role="status">
      <p>{progress.label}</p>
      {progress.finished && (
        <p>
          <a href={`/audits/${auditId}`}>
            {progress.status === 'review' ? 'Afficher les résultats' : 'Afficher l’audit'}
          </a>
        </p>
      )}
    </div>
  );
}
