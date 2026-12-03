import type { Browser, Page } from 'playwright';
import type { Finding } from '../types.js';
import { analyzeKeyboard, walkKeyboard } from './keyboard.js';
import { probeReflow } from './reflow.js';
import { analyzeSkipLink, checkSkipLink } from './skiplink.js';
import type { ProbeResult } from './types.js';

/** Lance les sondes dynamiques. Chaque sonde est isolée : l'échec de l'une n'arrête pas les autres. */
export async function runDynamicProbes(browser: Browser, page: Page, url: string, outDir: string): Promise<ProbeResult> {
  const findings: Finding[] = [];
  const warnings: string[] = [];

  const run = async (name: string, fn: () => Promise<ProbeResult>) => {
    try {
      const r = await fn();
      findings.push(...r.findings);
      warnings.push(...r.warnings);
    } catch (err) {
      warnings.push(`Test dynamique « ${name} » interrompu : ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // La sonde clavier modifie l'état de la page (focus, défilement) : elle passe après les mesures statiques.
  await run('clavier et lien d’évitement', async () => {
    const walk = await walkKeyboard(page);
    const kb = analyzeKeyboard(walk);
    walk.skipLink = await checkSkipLink(page, walk.steps);
    return { findings: [...kb.findings, ...analyzeSkipLink(walk)], warnings: kb.warnings };
  });

  // Le reflow ouvre son propre contexte (fenêtre de 320 px) et recharge la page.
  await run('rendu à 320 px', () => probeReflow(browser, url, outDir));

  return { findings, warnings };
}
