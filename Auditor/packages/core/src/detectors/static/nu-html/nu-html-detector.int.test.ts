import { describe, expect, it } from 'vitest';
import { useDetectorContext } from '../../../test-support/browser/detector-context.ts';
import { createNuHtmlDetector } from './nu-html-detector.ts';
import { runNuHtml } from './run-nu-html.ts';

// Java requis (spec 1.8) : chaque validation lance un processus Java (environ 1 s).

// Créé à chaque usage : une erreur de création fait échouer le test, pas le chargement du fichier.
const detector = () => createNuHtmlDetector();

async function audit(path: string) {
  const fixture = await useDetectorContext(path);
  const result = await detector().run(fixture.ctx);
  return { fixture, result };
}

describe('détecteur nu-html : validation du DOM rendu', () => {
  it('page invalide : les erreurs HTML, constats certains 8.2.1', async () => {
    const { result } = await audit('nu-html/invalid.html');
    expect(result.findings.map((f) => f.message)).toEqual([
      'Code source invalide : Duplicate ID “doublon”.',
      'Code source invalide : Element “div” not allowed as child of element “ul” in this context. (Suppressing further errors from this subtree.)',
      'Code source invalide : The element “a” with the attribute “href” must not appear as a descendant of the “button” element.',
      'Code source invalide : The “font” element is obsolete. Use CSS instead.',
    ]);
    for (const finding of result.findings) {
      expect(finding).toMatchObject({ criterion: '8.2', test: '8.2.1', level: 'certain' });
    }
    expect(result.warnings).toEqual([]);
  });

  it('limite : attribut doublé et div dans p, réparés par le navigateur, ne sont pas vus', async () => {
    const { result } = await audit('nu-html/invalid.html');
    const messages = result.findings.map((f) => f.message).join('\n');
    expect(messages).not.toMatch(/Duplicate attribute/);
    expect(messages).not.toMatch(/No “p” element in scope/);
  });

  it('l’erreur CSS de la page est ignorée', async () => {
    const { result } = await audit('nu-html/invalid.html');
    expect(result.findings.filter((f) => f.message.includes('CSS:'))).toEqual([]);
  });

  it('page valide : aucun constat', async () => {
    const { result } = await audit('nu-html/healthy.html');
    expect(result).toEqual({ findings: [], notApplicable: [], warnings: [] });
  });

  it('doctype HTML 4.01 : constat à vérifier et avertissement', async () => {
    const { result } = await audit('nu-html/legacy-doctype.html');
    expect(result.findings).toMatchObject([
      { message: 'Code source invalide : Duplicate ID “doublon”.', level: 'review' },
    ]);
    expect(result.warnings).toEqual([
      'Validation selon HTML (norme actuelle), pas selon le doctype déclaré : erreurs à confirmer.',
    ]);
  });

  it('page sans doctype : aucun constat sur le doctype (relève du 8.1)', async () => {
    const { result } = await audit('collector/no-doctype.html');
    expect(result.findings).toEqual([]);
  });
});

describe('détecteur nu-html : exécution', () => {
  it('Java introuvable : run est rejeté avec un message en français', async () => {
    const { ctx } = await useDetectorContext('nu-html/healthy.html');
    const missing = createNuHtmlDetector({ javaPath: '/chemin/inexistant/java' });
    await expect(missing.run(ctx)).rejects.toThrow(
      'Java introuvable : le Nu Html Checker demande Java 11 ou plus (commande java).',
    );
  });

  it('ne modifie pas la page', async () => {
    const { page, ctx } = await useDetectorContext('nu-html/invalid.html');
    const urlBefore = page.url();
    const domBefore = await page.content();
    await detector().run(ctx);
    expect(page.url()).toBe(urlBefore);
    expect(await page.content()).toBe(domBefore);
  });

  it('n’envoie aucune requête hors du serveur de fixtures', async () => {
    const { fixture } = await audit('nu-html/invalid.html');
    expect(fixture.blockedRequests).toEqual([]);
  });
});

describe('runNuHtml', () => {
  it('renvoie la sortie JSON du validateur, avec sa version', async () => {
    const raw = await runNuHtml(
      '<!DOCTYPE html><html lang="fr"><head><title>t</title></head><body><p id="a"></p><p id="a"></p></body></html>',
    );
    expect(raw.version).toMatch(/^26\.11\.28 /);
    expect(raw.messages.map((m) => m.message)).toContain('Duplicate ID “a”.');
  });

  it('caractères non ASCII transmis en UTF-8', async () => {
    const raw = await runNuHtml(
      '<!DOCTYPE html><html lang="fr"><head><title>été</title></head><body><p id="é"></p><p id="é"></p></body></html>',
    );
    expect(raw.messages.map((m) => m.message)).toContain('Duplicate ID “é”.');
  });

  // Ajouté en phase code (branche non exercée) : `echo` répond, mais pas en JSON.
  it('sortie illisible : rejeté', async () => {
    await expect(runNuHtml('<!DOCTYPE html>', { javaPath: 'echo' })).rejects.toThrow(
      /Sortie du Nu Html Checker illisible \(code 0\)/,
    );
  });

  it('délai dépassé : rejeté, processus arrêté', async () => {
    await expect(runNuHtml('<!DOCTYPE html>', { timeoutMs: 1 })).rejects.toThrow(/Délai dépassé/);
  });
});
