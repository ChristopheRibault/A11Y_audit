'use client';

import { useEffect } from 'react';

/**
 * Place le focus sur l'élément `targetId` une fois la page prise en charge par React. Sans
 * JavaScript, l'attribut `autofocus` suffit ; avec, React le retire en hydratant la page avant que
 * le navigateur l'applique.
 */
export function FocusOnMount({ targetId }: Readonly<{ targetId: string }>) {
  useEffect(() => {
    document.getElementById(targetId)?.focus();
  }, [targetId]);
  return null;
}
