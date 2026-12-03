import type { Finding } from '../types.js';

/** Un élément tel que décrit dans la page (focalisable attendu, ou élément qui a reçu le focus). */
export interface KeyStep {
  uid: number; // identifiant stable attribué dans la page ; -1 pour <body>
  tag: string;
  selector: string;
  name: string;
  href: string | null;
  tabindex: string | null;
  isBody: boolean;
  isIframe: boolean;
}

export interface SkipLinkCheck {
  uid: number;
  href: string;
  targetExists: boolean;
  inView: boolean;
  focusInside: boolean;
}

export type WalkEnd = 'cycle' | 'body' | 'trap' | 'loop' | 'limit';

export interface KeyboardWalk {
  expected: KeyStep[];
  steps: KeyStep[];
  endedBy: WalkEnd;
  trapAt: KeyStep | null;
  iframes: number;
  skipLink: SkipLinkCheck | null;
}

export interface ProbeResult {
  findings: Finding[];
  warnings: string[];
}
