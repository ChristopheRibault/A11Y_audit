import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { auditUrl } from './audit.js';
import { createLlm } from './ai/llm.js';
import { renderHtml } from './report.js';

function parseArgs(argv: string[]) {
  const urls: string[] = [];
  let noAi = false;
  let noDynamic = false;
  let out = 'reports';
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-ai') noAi = true;
    else if (a === '--no-dynamic') noDynamic = true;
    else if (a === '--out') out = argv[++i] ?? out;
    else if (a.startsWith('--out=')) out = a.slice('--out='.length);
    else if (!a.startsWith('--')) urls.push(a);
  }
  return { urls, noAi, noDynamic, out };
}

function slugify(url: string): string {
  if (url.startsWith('file:')) url = path.basename(url);
  return url
    .replace(/^[a-z]+:\/\//i, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
}

async function main() {
  const { urls, noAi, noDynamic, out } = parseArgs(process.argv.slice(2));
  if (urls.length === 0) {
    console.error('Usage : npm run audit -- <url> [<url>...] [--no-ai] [--no-dynamic] [--out dossier]');
    process.exit(1);
  }

  const llm = noAi ? null : createLlm();
  if (!noAi && !llm) {
    console.warn('Aucun fournisseur d’IA configuré : analyse IA désactivée (voir .env.example).');
  }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');

  for (const url of urls) {
    const outDir = path.join(out, `${slugify(url)}-${stamp}`);
    await fs.mkdir(outDir, { recursive: true });

    console.log(`\nAudit de ${url} …`);
    try {
      const report = await auditUrl(url, outDir, llm, { dynamic: !noDynamic });
      await fs.writeFile(path.join(outDir, 'report.json'), JSON.stringify(report, null, 2), 'utf8');
      await fs.writeFile(path.join(outDir, 'report.html'), renderHtml(report), 'utf8');

      const nc = report.criteria.filter((c) => c.status === 'non_conforme');
      const av = report.criteria.filter((c) => c.status === 'a_verifier');
      console.log(`  ${report.findings.length} constat(s) — ${nc.length} critère(s) non conforme(s), ${av.length} à vérifier`);
      for (const c of nc) console.log(`    ✗ ${c.criterion} (${c.findings.length})`);
      for (const c of av) console.log(`    ? ${c.criterion} (${c.findings.length})`);
      for (const w of report.warnings) console.log(`  ! ${w}`);
      console.log(`  Rapport : ${path.join(outDir, 'report.html')}`);
    } catch (err) {
      console.error(`  Échec : ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

main();
