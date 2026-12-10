import { renderToStaticMarkup } from 'react-dom/server';
import { PROPOSED_STATUSES, PROPOSED_STATUS_LABELS } from '@a11y-auditor/core/store';
import { describe, expect, it } from 'vitest';
import {
  Breadcrumb,
  DataTable,
  EmptyState,
  MAIN_ID,
  Notice,
  PageTitle,
  SiteFooter,
  SiteHeader,
  SkipLink,
  StatusTag,
} from './index.ts';

/** Élément `name` (attributs quelconques, dont `attrs` s'ils sont donnés) dont le contenu est `text`. */
function element(name: string, text: string, attrs = ''): RegExp {
  const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const attr = attrs === '' ? '' : `[^>]*${escape(attrs)}`;
  return new RegExp(`<${name}${attr}[^>]*>(?:<[^>]+>)*${escape(text)}(?:<[^>]+>)*</${name}>`);
}

describe('composants du design system (spec 5.1, §6.4)', () => {
  it.each(PROPOSED_STATUSES)('StatusTag %s : libellé en toutes lettres', (status) => {
    const html = renderToStaticMarkup(<StatusTag status={status} />);
    expect(html).toContain(PROPOSED_STATUS_LABELS[status].one);
  });

  it('DataTable : légende, en-têtes de colonnes et de lignes avec scope', () => {
    const html = renderToStaticMarkup(
      <DataTable
        caption="Pages de l’échantillon"
        columns={[
          { key: 'id', header: 'Page' },
          { key: 'type', header: 'Type' },
        ]}
        rows={[{ key: 'p1', header: 'page-1', cells: ['Accueil'] }]}
      />,
    );
    expect(html).toMatch(/^<table/);
    expect(html).toMatch(element('caption', 'Pages de l’échantillon'));
    expect(html).toMatch(element('th', 'Page', 'scope="col"'));
    expect(html).toMatch(element('th', 'Type', 'scope="col"'));
    expect(html).toMatch(element('th', 'page-1', 'scope="row"'));
    expect(html).toMatch(element('td', 'Accueil'));
    expect(html).toMatch(/<thead>.*<\/thead><tbody>.*<\/tbody>/);
  });

  it('DataTable : légende obligatoire (typage)', () => {
    // @ts-expect-error la légende est obligatoire
    const table = <DataTable columns={[]} rows={[]} />;
    expect(table).toBeDefined();
  });

  it('Breadcrumb : nav nommée, liste ordonnée, page courante marquée et sans lien', () => {
    const html = renderToStaticMarkup(
      <Breadcrumb items={[{ label: 'Audits', href: '/' }, { label: 'Essai' }]} />,
    );
    expect(html).toMatch(/^<nav[^>]*aria-label="Fil d’Ariane"/);
    expect(html).toContain('<ol');
    expect(html).toMatch(element('a', 'Audits', 'href="/"'));
    expect(html).toMatch(/aria-current="page"[^>]*>Essai</);
    expect(html).not.toMatch(element('a', 'Essai'));
  });

  it('SkipLink : premier lien vers la zone principale', () => {
    expect(MAIN_ID).toBe('contenu');
    const html = renderToStaticMarkup(<SkipLink />);
    expect(html).toMatch(element('a', 'Aller au contenu', 'href="#contenu"'));
  });

  it('PageTitle : titre de niveau 1', () => {
    expect(renderToStaticMarkup(<PageTitle>Audits</PageTitle>)).toMatch(element('h1', 'Audits'));
  });

  it('SiteHeader : en-tête, nom de l’outil lié à l’accueil, rappel « pré-audit »', () => {
    const html = renderToStaticMarkup(<SiteHeader />);
    expect(html).toMatch(/^<header/);
    expect(html).toMatch(element('a', 'A11Y Auditor', 'href="/"'));
    expect(html).toContain(
      'Pré-audit automatique : propositions à valider par un auditeur, pas un audit officiel.',
    );
  });

  it('SiteFooter : pied de page', () => {
    expect(renderToStaticMarkup(<SiteFooter />)).toMatch(/^<footer/);
  });

  it('Notice : contenu rendu', () => {
    expect(renderToStaticMarkup(<Notice>Attention</Notice>)).toContain('Attention');
  });

  it('EmptyState : titre de niveau 2 et explication', () => {
    const html = renderToStaticMarkup(
      <EmptyState title="Aucun audit enregistré">
        <p>Lancez un audit.</p>
      </EmptyState>,
    );
    expect(html).toMatch(element('h2', 'Aucun audit enregistré'));
    expect(html).toContain('<p>Lancez un audit.</p>');
  });
});
