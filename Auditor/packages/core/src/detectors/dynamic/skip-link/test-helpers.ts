import type { FocusTarget } from '../focus-tool.ts';
import type { SkipLinkCandidate } from './probe.ts';

/** Élément de relevé : sélecteur `#<id>`, extrait reconstitué. */
export function target(uid: number, id: string, name: string, tag = 'a'): FocusTarget {
  return { uid, selector: `#${id}`, tag, name, html: `<${tag} id="${id}">${name}</${tag}>` };
}

/** Candidat sain : visible au focus, cible = zone principale. */
export function candidate(
  link: FocusTarget,
  fragment: string,
  extra: Partial<SkipLinkCandidate> = {},
): SkipLinkCandidate {
  return {
    link,
    fragment,
    visibleOnFocus: true,
    target: target(100 + link.uid, fragment, '', 'main'),
    targetVsMain: 'is',
    ...extra,
  };
}
