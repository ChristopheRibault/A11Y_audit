// Feuilles globales d'abord : tokens.css déclare l'ordre des couches avant tout module CSS des composants.
import '../ui/tokens.css';
import '../ui/base.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { MAIN_ID, SiteFooter, SiteHeader, SkipLink } from '../ui/index.ts';

export const metadata: Metadata = {
  // Le modèle ne vaut que pour les segments enfants : les écrans de la racine donnent leur titre complet.
  title: { template: '%s – A11Y Auditor', default: 'A11Y Auditor' },
  robots: { index: false, follow: false },
};

/** Mise en page commune (spec 5.1, §6). */
export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="fr">
      <body>
        <SkipLink />
        <SiteHeader />
        <main id={MAIN_ID}>{children}</main>
        <SiteFooter />
      </body>
    </html>
  );
}
