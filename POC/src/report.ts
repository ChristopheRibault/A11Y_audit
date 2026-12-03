import type { AuditReport, CriterionStatus, Finding, Level } from './types.js';

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const STATUS_LABEL: Record<CriterionStatus, string> = {
  non_conforme: 'Non conforme (détecté)',
  a_verifier: 'À vérifier',
  aucun_probleme_detecte: 'Aucun problème détecté (à confirmer)',
  non_evalue: 'Non évalué',
};

const LEVEL_LABEL: Record<Level, string> = {
  certain: 'Détecté par un outil',
  ai: 'Proposé par l’IA — à valider',
  review: 'Outil : vérification demandée',
};

function renderFinding(f: Finding): string {
  return `<li>
  <p><strong>${esc(f.message)}</strong> <span class="tag">${LEVEL_LABEL[f.level]}</span></p>
  ${f.selector ? `<p>Élément : <code>${esc(f.selector)}</code></p>` : ''}
  ${f.html ? `<pre>${esc(f.html)}</pre>` : ''}
  ${f.reason ? `<p>Analyse : ${esc(f.reason)}</p>` : ''}
  ${f.recommendation ? `<p>Recommandation : ${esc(f.recommendation)}</p>` : ''}
  ${f.evidence ? `<p>Capture : <a href="${esc(f.evidence)}">${esc(f.evidence)}</a></p>` : ''}
  ${f.helpUrl ? `<p><a href="${esc(f.helpUrl)}">Documentation de la règle</a></p>` : ''}
</li>`;
}

export function renderHtml(r: AuditReport): string {
  const rows = r.criteria
    .map((c) => {
      const body = c.findings.length
        ? `<ul>${c.findings.map(renderFinding).join('')}</ul>`
        : '<p>Aucun constat.</p>';
      return `<details class="${c.status}">
  <summary><span class="crit">${esc(c.criterion)}</span> ${esc(c.title)} — <em>${STATUS_LABEL[c.status]}</em> (${c.findings.length})</summary>
  ${body}
</details>`;
    })
    .join('\n');

  const manual = r.manualChecklist
    .map((m) => `<li><strong>${esc(m.criterion)}</strong> ${esc(m.title)} — ${esc(m.hint)}</li>`)
    .join('\n');

  const warnings = r.warnings.length
    ? `<section><h2>Avertissements</h2><ul>${r.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul></section>`
    : '';

  return `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Pré-audit RGAA — ${esc(r.page.title || r.url)}</title>
<style>
  :root { color-scheme: light; }
  body { font-family: system-ui, sans-serif; max-width: 62rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.55; color: #1a1a1a; background: #fff; }
  details { border: 1px solid #767676; border-radius: 6px; margin: .5rem 0; padding: .5rem .75rem; }
  details.non_conforme { border-left: 6px solid #a31515; }
  details.a_verifier { border-left: 6px solid #8a5a00; }
  details.aucun_probleme_detecte { border-left: 6px solid #2f6b2f; }
  details.non_evalue { border-left: 6px solid #5f5f5f; }
  summary { cursor: pointer; }
  .crit { font-weight: 700; }
  .tag { font-size: .85rem; background: #eee; border-radius: 4px; padding: 0 .4rem; }
  pre, code { background: #f3f3f3; }
  pre { padding: .5rem; overflow-x: auto; white-space: pre-wrap; }
  .notice { background: #fff4d6; border: 1px solid #8a5a00; padding: .75rem; border-radius: 6px; }
</style>
</head>
<body>
<h1>Pré-audit RGAA</h1>
<p class="notice"><strong>Ce rapport n’est pas un audit RGAA officiel.</strong> Il résulte d’une analyse automatisée (code rendu + IA) d’une seule page. Les verdicts de l’IA sont des propositions à valider par un auditeur, et les critères listés plus bas exigent des tests manuels.</p>
<dl>
  <dt>Page</dt><dd><a href="${esc(r.url)}">${esc(r.url)}</a> — ${esc(r.page.title)}</dd>
  <dt>Date</dt><dd>${esc(r.date)}</dd>
  <dt>Analyse IA</dt><dd>${r.aiEnabled ? `activée (${esc(r.model ?? '')})` : 'désactivée'}</dd>
</dl>
${warnings}
<section>
  <h2>Résultats par critère</h2>
  ${rows}
</section>
<section>
  <h2>À tester manuellement (non couvert par l’outil)</h2>
  <ul>${manual}</ul>
</section>
</body>
</html>
`;
}
