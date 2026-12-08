import { describe, expect, it } from 'vitest';
import type { Finding } from '../../../model/index.ts';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { createHtmlChecksDetector } from './html-checks-detector.ts';

// Créé à chaque usage : une erreur de création fait échouer le test, pas le chargement du fichier.
const detector = () => createHtmlChecksDetector();

async function audit(path: string) {
  const fixture = await useDetectorContext(path);
  const result = await detector().run(fixture.ctx);
  return { fixture, result };
}

function rules(findings: readonly Finding[]): string[] {
  return findings.map((finding) => finding.ruleId);
}

describe('détecteur html-checks : doctype (8.1)', () => {
  it('page sans doctype : constat certain, preuve = début du DOM rendu', async () => {
    const { result } = await audit('collector/no-doctype.html');
    expect(result.findings).toHaveLength(1);
    expect(result.findings[0]).toMatchObject({
      criterion: '8.1',
      ruleId: 'doctype-missing',
      level: 'certain',
    });
    expect(result.findings[0]?.evidence[0]).toMatchObject({
      kind: 'excerpt',
      value: expect.stringMatching(/^<html lang="fr">/) as unknown,
    });
  });

  it('doctype XHTML 1.0 Strict : aucun constat', async () => {
    const { result } = await audit('collector/xhtml-doctype.html');
    expect(result.findings).toEqual([]);
  });

  it('doctype HTML 3.2 : à vérifier (8.1.2)', async () => {
    const { result } = await audit('html-checks/doctype-unknown.html');
    expect(result.findings).toMatchObject([
      {
        criterion: '8.1',
        test: '8.1.2',
        ruleId: 'doctype-unknown',
        level: 'review',
        evidence: [{ value: '<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 3.2 Final//EN">' }],
      },
    ]);
  });
});

describe('détecteur html-checks : champ avec placeholder seul (11.1)', () => {
  it('signale les seuls champs affichés sans étiquette, dans l’ordre du document', async () => {
    const { result } = await audit('html-checks/placeholder.html');
    expect(rules(result.findings).every((ruleId) => ruleId === 'placeholder-only')).toBe(true);
    const placeholders = result.findings.map((f) => /« (.*) »/.exec(f.message)?.[1]);
    expect(placeholders).toEqual([
      'Rechercher',
      'Votre courriel',
      'Votre message',
      'Prénom',
      'Téléphone',
      'Société',
      'Sans id 1',
      'Sans id 2',
      'Doublon 1',
      'Doublon 2',
    ]);
    for (const finding of result.findings) {
      expect(finding).toMatchObject({ criterion: '11.1', test: '11.1.1', level: 'certain' });
    }
  });

  it('champ avec un id unique : sélecteur #id', async () => {
    const { result } = await audit('html-checks/placeholder.html');
    const selectors = result.findings.flatMap((f) =>
      f.evidence[0]?.kind === 'element' ? [f.evidence[0].selector] : [],
    );
    expect(selectors.slice(0, 6)).toEqual([
      '#placeholder-seul',
      '#placeholder-seul-email',
      '#placeholder-seul-textarea',
      '#labelledby-casse',
      '#label-vide',
      '#aria-label-vide',
    ]);
  });

  it('chaque sélecteur retrouve exactement le champ signalé', async () => {
    const { result, fixture } = await audit('html-checks/placeholder.html');
    expect(result.findings).toHaveLength(10);
    for (const finding of result.findings) {
      const evidence = finding.evidence[0];
      if (evidence?.kind !== 'element') throw new Error('preuve sans élément');
      const located = fixture.page.locator(evidence.selector);
      expect(await located.count(), evidence.selector).toBe(1);
      const placeholder = await located.getAttribute('placeholder');
      expect(finding.message).toContain(`« ${placeholder ?? ''} »`);
      expect(evidence.html).toContain(`placeholder="${placeholder ?? ''}"`);
    }
  });
});

describe('détecteur html-checks : pages saines', () => {
  it.each(['html-checks/healthy.html', 'axe/healthy.html', 'collector/html5.html'])(
    '%s : aucun constat',
    async (path) => {
      const { result } = await audit(path);
      expect(result).toEqual({ findings: [], notApplicable: [], warnings: [] });
    },
  );
});

describe('détecteur html-checks : exécution', () => {
  it('ne modifie pas la page', async () => {
    const { page, ctx } = await useDetectorContext('html-checks/placeholder.html');
    const urlBefore = page.url();
    const domBefore = await page.content();
    await detector().run(ctx);
    expect(page.url()).toBe(urlBefore);
    expect(await page.content()).toBe(domBefore);
    expect(page.context().pages()).toEqual([page]);
  });

  it('n’envoie aucune requête hors du serveur de fixtures', async () => {
    const { fixture } = await audit('html-checks/placeholder.html');
    expect(fixture.blockedRequests).toEqual([]);
  });

  it('page fermée : run est rejeté', async () => {
    const { page, ctx } = await useDetectorContext('html-checks/placeholder.html');
    await page.close();
    await expect(detector().run(ctx)).rejects.toThrow();
  });
});
