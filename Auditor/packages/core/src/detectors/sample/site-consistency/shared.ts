import type { CriterionId, Evidence, Finding, TestId } from '../../../model/index.ts';
import type { SampleAnalysis, SamplePageData } from '../../../sample/sample-detector.ts';
import { truncateExcerpt } from '../../excerpt.ts';
import { classifyNavBlock, linkOverlap, type NavRole } from './classify.ts';
import type { NavBlock, SiteFeatures } from './features.ts';
import { SITE_CONSISTENCY_DETECTOR_ID } from './ids.ts';

export type SitePage = SamplePageData<SiteFeatures>;
export type SitePages = readonly SitePage[];

/** Résultat en construction : chaque page relevée y figure, sans critère au départ. */
export function emptyAnalysis(pages: SitePages): SampleAnalysis {
  return {
    pages: Object.fromEntries(
      pages.map((page) => [
        page.id,
        { criteria: [], result: { findings: [], notApplicable: [], warnings: [] } },
      ]),
    ),
    warnings: [],
  };
}

function outcome(analysis: SampleAnalysis, id: string) {
  const found = analysis.pages[id];
  if (found === undefined) throw new Error(`Page inconnue de l'analyse : ${id}`);
  return found;
}

export function cover(analysis: SampleAnalysis, id: string, criterion: CriterionId): void {
  const target = outcome(analysis, id);
  if (!target.criteria.includes(criterion)) target.criteria.push(criterion);
}

export function proposeNotApplicable(
  analysis: SampleAnalysis,
  id: string,
  criterion: CriterionId,
): void {
  outcome(analysis, id).result.notApplicable.push(criterion);
}

export function report(analysis: SampleAnalysis, id: string, finding: Finding): void {
  outcome(analysis, id).result.findings.push(finding);
}

/** Constat « à vérifier » du détecteur (spec 4.2 : jamais `certain`). */
export function reviewFinding(
  test: TestId,
  ruleId: string,
  message: string,
  evidence: Evidence[],
): Finding {
  return {
    criterion: test.split('.').slice(0, 2).join('.'),
    test,
    detector: SITE_CONSISTENCY_DETECTOR_ID,
    ruleId,
    level: 'review',
    message,
    evidence,
  };
}

export function element(selector: string): Evidence {
  return { kind: 'element', selector };
}

export function excerpt(label: string, value: string): Evidence {
  return { kind: 'excerpt', label, value: truncateExcerpt(value === '' ? '(vide)' : value) };
}

/** Pages par ensemble, dans l'ordre du plan. */
export function groupsOf(pages: SitePages): SitePage[][] {
  const groups = new Map<string, SitePage[]>();
  for (const page of pages) groups.set(page.group, [...(groups.get(page.group) ?? []), page]);
  return [...groups.values()];
}

/** Bloc de navigation reconnu d'une page à l'autre (spec 4.2 §7.1). */
export interface NavCluster {
  role: NavRole;
  /** Première page de la liste où le bloc apparaît, et son bloc. */
  reference: { pageId: string; block: NavBlock };
  blocks: Map<string, NavBlock>;
}

const MATCHED_ROLES = new Set<NavRole>(['skip', 'breadcrumb', 'menu']);
const MIN_LINK_OVERLAP = 0.5;

const nameOf = (block: NavBlock): string => block.name.trim().toLowerCase();

function sameBlock(cluster: NavCluster, role: NavRole, block: NavBlock): boolean {
  if (cluster.role !== role) return false;
  if (role === 'skip') return true;
  const name = nameOf(block);
  const sameName = name !== '' && name === nameOf(cluster.reference.block);
  if (role === 'breadcrumb') return sameName;
  return sameName || linkOverlap(cluster.reference.block, block) >= MIN_LINK_OVERLAP;
}

/** Mise en correspondance des menus, fils d'Ariane et liens d'évitement des pages données. */
export function matchNavigationBlocks(pages: SitePages): NavCluster[] {
  const clusters: NavCluster[] = [];
  for (const page of pages) {
    for (const block of page.data.navBlocks) {
      const role = classifyNavBlock(block);
      if (!MATCHED_ROLES.has(role)) continue;
      const cluster = clusters.find((c) => !c.blocks.has(page.id) && sameBlock(c, role, block));
      if (cluster === undefined) {
        clusters.push({
          role,
          reference: { pageId: page.id, block },
          blocks: new Map([[page.id, block]]),
        });
      } else {
        cluster.blocks.set(page.id, block);
      }
    }
  }
  return clusters;
}

/** « le menu « Menu principal » », ou le sélecteur à défaut de nom. */
export function describeBlock(block: NavBlock): string {
  return block.name.trim() === ''
    ? `le bloc de navigation ${block.selector}`
    : `le bloc de navigation « ${block.name.trim()} »`;
}
