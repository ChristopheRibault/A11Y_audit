import type { Finding, PageData } from '../types.js';
import { judge, type JudgeItem, type Kind, type Verdict } from './judge.js';
import type { LlmClient } from './llm.js';

const MAX_ITEMS = 40; // garde-fou coût : nombre d'éléments envoyés par catégorie

interface Candidate {
  item: JudgeItem;
  selector?: string;
  label: string; // texte affiché dans le constat
}

function toFindings(
  kind: Kind,
  criterion: string,
  candidates: Candidate[],
  verdicts: Verdict[],
  startIndex: number,
  what: string,
): Finding[] {
  const byId = new Map(candidates.map((c) => [c.item.id, c]));
  const findings: Finding[] = [];
  let n = startIndex;
  for (const v of verdicts) {
    if (v.verdict === 'pertinent') continue;
    const c = byId.get(v.id);
    if (!c) continue;
    findings.push({
      id: `ai-${++n}`,
      criterion,
      source: 'ai',
      level: 'ai',
      status: v.verdict === 'non_pertinent' ? 'non_conforme' : 'a_verifier',
      message: `${what} « ${c.label} » : ${v.verdict === 'non_pertinent' ? 'jugé non pertinent' : 'pertinence incertaine'}.`,
      selector: c.selector,
      reason: v.reason,
    });
  }
  return findings;
}

/** Jugements de pertinence confiés au modèle. Les verdicts de l'IA sont toujours des PROPOSITIONS à relire. */
export async function runAiChecks(
  llm: LlmClient,
  page: PageData,
): Promise<{ findings: Finding[]; warnings: string[] }> {
  const findings: Finding[] = [];
  const warnings: string[] = [];

  const run = async (kind: Kind, criterion: string, candidates: Candidate[], what: string) => {
    if (candidates.length === 0) return;
    const { verdicts, error } = await judge(llm, kind, candidates.map((c) => c.item));
    if (verdicts === null) {
      warnings.push(
        `L’analyse IA « ${kind} » (critère ${criterion}) a échoué : à vérifier manuellement. Cause : ${error ?? 'inconnue'}`,
      );
      return;
    }
    findings.push(...toFindings(kind, criterion, candidates, verdicts, findings.length, what));
  };

  // 1.3 — alternatives d'images non vides
  const images = page.images.filter((i) => i.alt !== null && i.alt.trim() !== '').slice(0, MAX_ITEMS);
  await run(
    'image-alt',
    '1.3',
    images.map((img, i) => ({
      item: {
        id: `img${i}`,
        data: { fichier: img.src, alt: img.alt ?? '', contexte: img.context, dansUnLien: img.insideLink ? 'oui' : 'non' },
      },
      selector: img.selector,
      label: img.alt ?? '',
    })),
    'Alternative d’image',
  );

  // 6.1 — intitulés de liens (dédoublonnés)
  const seen = new Set<string>();
  const links = page.links
    .filter((l) => l.name.trim() !== '')
    .filter((l) => {
      const key = `${l.name}|${l.href}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_ITEMS);
  await run(
    'link',
    '6.1',
    links.map((l, i) => ({
      item: { id: `lnk${i}`, data: { intitule: l.name, href: l.href, contexte: l.context } },
      selector: l.selector,
      label: l.name,
    })),
    'Lien',
  );

  // 11.2 — étiquettes de champs
  const fields = page.fields.filter((f) => f.label.trim() !== '').slice(0, MAX_ITEMS);
  await run(
    'form-label',
    '11.2',
    fields.map((f, i) => ({
      item: { id: `fld${i}`, data: { type: f.type, etiquette: f.label, placeholder: f.placeholder } },
      selector: f.selector,
      label: f.label,
    })),
    'Étiquette de champ',
  );

  // 8.6 — titre de page
  if (page.title.trim() !== '') {
    await run(
      'page-title',
      '8.6',
      [
        {
          item: { id: 'title', data: { titre: page.title, h1: page.h1 ?? '(aucun h1 dans la page)', url: page.url } },
          label: page.title,
        },
      ],
      'Titre de page',
    );
  }

  return { findings, warnings };
}
