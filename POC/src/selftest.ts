import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { auditUrl } from './audit.js';
import type { AuditReport, Finding } from './types.js';

interface Expectation {
  criterion?: string;
  source?: Finding['source'];
  level?: Finding['level'];
}

interface Case {
  file: string;
  mustHave: Expectation[];
  mustNotHave: Expectation[];
  /** Si vrai, aucun constat de niveau « certain » n'est toléré (page censée être saine). */
  noCertain?: boolean;
}

const CASES: Case[] = [
  {
    file: 'bad.html',
    mustHave: [
      { criterion: '10.11', source: 'dynamic', level: 'certain' },
      { criterion: '12.7', source: 'dynamic' },
      { criterion: '7.3', source: 'dynamic' },
      { criterion: '12.8', source: 'axe' },
      { criterion: '1.1', source: 'axe' },
      { criterion: '8.1', source: 'custom' },
    ],
    mustNotHave: [{ criterion: '12.9', source: 'dynamic' }],
  },
  {
    file: 'trap.html',
    mustHave: [
      { criterion: '12.9', source: 'dynamic' },
      { criterion: '12.7', source: 'dynamic', level: 'certain' },
    ],
    mustNotHave: [],
  },
  {
    file: 'loop.html',
    mustHave: [{ criterion: '12.9', source: 'dynamic' }],
    mustNotHave: [],
  },
  {
    file: 'good.html',
    mustHave: [],
    mustNotHave: [{ source: 'dynamic' }],
    noCertain: true,
  },
];

const matches = (f: Finding, e: Expectation) =>
  (!e.criterion || f.criterion === e.criterion) && (!e.source || f.source === e.source) && (!e.level || f.level === e.level);

const label = (e: Expectation) => [e.criterion && `critère ${e.criterion}`, e.source && `source ${e.source}`, e.level && `niveau ${e.level}`].filter(Boolean).join(', ');

async function main() {
  const fixtures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../fixtures');
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-selftest-'));
  let failures = 0;

  for (const c of CASES) {
    console.log(`\n${c.file}`);
    let report: AuditReport;
    try {
      report = await auditUrl(pathToFileURL(path.join(fixtures, c.file)).href, tmp, null, { dynamic: true });
    } catch (err) {
      console.log(`  ✗ audit impossible : ${err instanceof Error ? err.message : String(err)}`);
      failures++;
      continue;
    }

    for (const e of c.mustHave) {
      const ok = report.findings.some((f) => matches(f, e));
      console.log(`  ${ok ? '✓' : '✗'} doit relever : ${label(e)}`);
      if (!ok) failures++;
    }
    for (const e of c.mustNotHave) {
      const found = report.findings.filter((f) => matches(f, e));
      console.log(`  ${found.length === 0 ? '✓' : '✗'} ne doit pas relever : ${label(e)}`);
      for (const f of found) console.log(`      → ${f.criterion} ${f.message}`);
      if (found.length > 0) failures++;
    }
    if (c.noCertain) {
      const certain = report.findings.filter((f) => f.level === 'certain');
      console.log(`  ${certain.length === 0 ? '✓' : '✗'} aucun constat « certain » sur une page saine`);
      for (const f of certain) console.log(`      → ${f.criterion} ${f.message}`);
      if (certain.length > 0) failures++;
    }
    for (const w of report.warnings) console.log(`  ! ${w}`);
  }

  console.log(failures === 0 ? '\nTous les contrôles passent.' : `\n${failures} contrôle(s) en échec.`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
