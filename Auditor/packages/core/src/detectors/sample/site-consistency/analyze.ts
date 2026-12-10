import type { SampleAnalysis } from '../../../sample/sample-detector.ts';
import {
  POSITION_TOLERANCE_PX,
  classifyNavBlock,
  functionKey,
  normalizeLabel,
} from './classify.ts';
import type { Access, FormField, SiteFeatures } from './features.ts';
import {
  cover,
  describeBlock,
  element,
  emptyAnalysis,
  excerpt,
  groupsOf,
  matchNavigationBlocks,
  proposeNotApplicable,
  report,
  reviewFinding,
  type NavCluster,
  type SitePage,
  type SitePages,
} from './shared.ts';

export type { SitePages } from './shared.ts';

const outOfTolerance = (delta: number): boolean => Math.abs(delta) > POSITION_TOLERANCE_PX;

/** 12.1 : deux systèmes de navigation au moins sur chaque page (spec 4.2 §6). */
export function analyzeNavigationSystems(pages: SitePages): SampleAnalysis {
  const analysis = emptyAnalysis(pages);
  for (const page of pages) {
    if (page.type === 'authentification') continue;
    cover(analysis, page.id, '12.1');
    const { navBlocks, search, sitemap } = page.data;
    const systems: [string, boolean][] = [
      ['menu', navBlocks.some((block) => classifyNavBlock(block) === 'menu')],
      ['moteur de recherche', search !== null],
      ['plan du site', sitemap !== null || page.type === 'plan-du-site'],
    ];
    const found = systems.filter(([, present]) => present).map(([name]) => name);
    if (found.length >= 2) continue;
    const missing = systems.filter(([, present]) => !present).map(([name]) => name);
    report(
      analysis,
      page.id,
      reviewFinding(
        '12.1.1',
        'navigation-systems-missing',
        `Système de navigation repéré : ${found.join(', ') || 'aucun'} ; il en faut deux parmi menu, ` +
          `moteur de recherche et plan du site (non repérés : ${missing.join(', ')}). ` +
          'Un menu sans balise nav ni rôle navigation n’est pas repéré.',
        [
          {
            kind: 'measure',
            name: 'systèmes de navigation repérés',
            value: found.length,
            expected: 'au moins 2',
          },
        ],
      ),
    );
  }
  return analysis;
}

/** Écart de place d'un bloc par rapport à la référence (blocs visibles seulement). */
function checkPlace(analysis: SampleAnalysis, page: SitePage, cluster: NavCluster): void {
  const block = cluster.blocks.get(page.id);
  const { pageId, block: reference } = cluster.reference;
  if (block === undefined || pageId === page.id || !block.visible || !reference.visible) return;
  const deltas: [string, number][] = [
    ['écart horizontal', block.rect.x - reference.rect.x],
    ['écart vertical', block.rect.y - reference.rect.y],
    ['écart de largeur', block.rect.width - reference.rect.width],
  ];
  if (!deltas.some(([, delta]) => outOfTolerance(delta))) return;
  report(
    analysis,
    page.id,
    reviewFinding(
      '12.2.1',
      'navigation-moved',
      `${capitalize(describeBlock(block))} n’est pas à la même place que sur ${pageId} ` +
        `(écart de plus de ${POSITION_TOLERANCE_PX} px).`,
      [
        element(block.selector),
        ...deltas.map(([name, value]) => ({ kind: 'measure' as const, name, value, unit: 'px' })),
      ],
    ),
  );
}

/** Menu présent sur la moitié au moins des pages, absent de celle-ci. */
function checkPresence(
  analysis: SampleAnalysis,
  page: SitePage,
  cluster: NavCluster,
  pageCount: number,
): void {
  if (cluster.role !== 'menu' || cluster.blocks.has(page.id)) return;
  if (cluster.blocks.size * 2 < pageCount) return;
  const { pageId, block } = cluster.reference;
  report(
    analysis,
    page.id,
    reviewFinding(
      '12.2.1',
      'navigation-missing',
      `${capitalize(describeBlock(block))}, présent sur ${pageId} et sur ${cluster.blocks.size} ` +
        `page(s) de l’ensemble, est absent de cette page.`,
      [excerpt('menu absent', block.name.trim() || block.selector)],
    ),
  );
}

/** Ordre relatif des blocs communs, comparé à la première page de l'ensemble. */
function checkOrder(
  analysis: SampleAnalysis,
  page: SitePage,
  reference: SitePage,
  clusters: NavCluster[],
): void {
  if (page.id === reference.id) return;
  const common = clusters.filter((c) => c.blocks.has(page.id) && c.blocks.has(reference.id));
  const sequence = (id: string) =>
    [...common]
      .sort((a, b) => (a.blocks.get(id)?.order ?? 0) - (b.blocks.get(id)?.order ?? 0))
      .map((c) => c.reference.block);
  const here = sequence(page.id);
  const there = sequence(reference.id);
  if (here.every((block, i) => block === there[i])) return;
  const names = (blocks: typeof here) => blocks.map(describeBlock).join(', ');
  report(
    analysis,
    page.id,
    reviewFinding(
      '12.2.1',
      'navigation-order-changed',
      `Les blocs de navigation ne sont pas dans le même ordre dans le code source que sur ${reference.id}.`,
      [
        excerpt('ordre sur cette page', names(here)),
        excerpt(`ordre sur ${reference.id}`, names(there)),
      ],
    ),
  );
}

/** 12.2 : menus et barres de navigation à la même place, dans le même ordre (spec 4.2 §7). */
export function analyzeNavigationConsistency(pages: SitePages): SampleAnalysis {
  const analysis = emptyAnalysis(pages);
  for (const group of groupsOf(pages)) {
    const others = group.filter((page) => page.type !== 'accueil');
    for (const home of group.filter((page) => page.type === 'accueil')) {
      cover(analysis, home.id, '12.2');
      proposeNotApplicable(analysis, home.id, '12.2');
    }
    const [reference] = others;
    if (reference === undefined || others.length < 2) continue;
    const clusters = matchNavigationBlocks(others);
    for (const page of others) {
      cover(analysis, page.id, '12.2');
      for (const cluster of clusters) {
        checkPlace(analysis, page, cluster);
        checkPresence(analysis, page, cluster, others.length);
      }
      checkOrder(analysis, page, reference, clusters);
    }
  }
  return analysis;
}

interface AccessFamily {
  key: 'sitemap' | 'search';
  criterion: '12.4' | '12.5';
  rule: string;
  label: string;
}

const ACCESS_FAMILIES: readonly AccessFamily[] = [
  { key: 'sitemap', criterion: '12.4', rule: 'sitemap-access', label: 'au plan du site' },
  { key: 'search', criterion: '12.5', rule: 'search-access', label: 'au moteur de recherche' },
];

function accessMoved(access: Access, reference: Access): boolean {
  if (access.region !== reference.region) return true;
  if (!access.visible || !reference.visible) return false;
  const dx = access.rect.x - reference.rect.x;
  const dy = access.rect.y - reference.rect.y;
  // Pied de page : sa hauteur dépend de la longueur de la page.
  return outOfTolerance(dx) || (access.region !== 'footer' && outOfTolerance(dy));
}

/** L'accès est-il après le bloc (ordre dans le document) ? Par bloc commun aux deux pages. */
function orderChanged(
  page: SitePage,
  access: Access,
  reference: SitePage,
  referenceAccess: Access,
  clusters: NavCluster[],
): boolean {
  return clusters.some((cluster) => {
    const here = cluster.blocks.get(page.id);
    const there = cluster.blocks.get(reference.id);
    if (here === undefined || there === undefined) return false;
    return here.order < access.order !== there.order < referenceAccess.order;
  });
}

function checkAccess(
  analysis: SampleAnalysis,
  family: AccessFamily,
  page: SitePage,
  reference: SitePage & { access: Access },
  clusters: NavCluster[],
): void {
  const { criterion, rule, label } = family;
  const access = page.data[family.key];
  const refAccess = reference.access;
  const finding = (
    test: number,
    suffix: string,
    message: string,
    evidence: ReturnType<typeof element>[],
  ) =>
    report(
      analysis,
      page.id,
      reviewFinding(`${criterion}.${test}`, `${rule}-${suffix}`, message, evidence),
    );
  if (access === null) {
    finding(
      1,
      'missing',
      `Aucun accès ${label} repéré sur cette page, alors que ${reference.id} en a un.`,
      [excerpt(`accès sur ${reference.id}`, `${refAccess.selector} (« ${refAccess.name} »)`)],
    );
    return;
  }
  if (access.kind !== refAccess.kind) {
    finding(
      1,
      'different',
      `L’accès ${label} n’est pas de même nature que sur ${reference.id} (${KIND_LABELS[access.kind]} au lieu de ${KIND_LABELS[refAccess.kind]}).`,
      [element(access.selector)],
    );
  }
  if (accessMoved(access, refAccess)) {
    finding(2, 'moved', `L’accès ${label} n’est pas à la même place que sur ${reference.id}.`, [
      element(access.selector),
      excerpt('région', `${access.region} (sur ${reference.id} : ${refAccess.region})`),
      {
        kind: 'measure',
        name: 'écart horizontal',
        value: access.rect.x - refAccess.rect.x,
        unit: 'px',
      },
      {
        kind: 'measure',
        name: 'écart vertical',
        value: access.rect.y - refAccess.rect.y,
        unit: 'px',
      },
    ]);
  }
  if (orderChanged(page, access, reference, refAccess, clusters)) {
    finding(
      3,
      'order',
      `L’accès ${label} ne se présente pas dans le même ordre relatif aux menus que sur ${reference.id}.`,
      [element(access.selector)],
    );
  }
}

const KIND_LABELS: Record<Access['kind'], string> = {
  field: 'champ',
  button: 'bouton',
  link: 'lien',
};

/** 12.4 et 12.5 : accès au plan du site et au moteur de recherche identiques (spec 4.2 §8). */
export function analyzeAccessConsistency(pages: SitePages): SampleAnalysis {
  const analysis = emptyAnalysis(pages);
  for (const family of ACCESS_FAMILIES) {
    for (const group of groupsOf(pages)) {
      const first = group.find((page) => page.data[family.key] !== null);
      const firstAccess = first === undefined ? null : first.data[family.key];
      if (first === undefined || firstAccess === null) {
        const name = group[0]?.group ?? '';
        analysis.warnings.push(`Aucun accès ${family.label} repéré dans l’ensemble « ${name} ».`);
        continue;
      }
      if (group.length < 2) continue;
      const clusters = matchNavigationBlocks(group);
      const reference = { ...first, access: firstAccess };
      for (const page of group) {
        cover(analysis, page.id, family.criterion);
        if (page.id !== first.id) checkAccess(analysis, family, page, reference, clusters);
      }
    }
  }
  return analysis;
}

interface KeyedField {
  field: FormField;
  normalized: string;
}

/** Champs comparables d'une page, par clé de fonction (étiquette non vide). */
function fieldsByKey(data: SiteFeatures): Map<string, KeyedField[]> {
  const byKey = new Map<string, KeyedField[]>();
  for (const field of data.fields) {
    const key = functionKey(field);
    const normalized = normalizeLabel(field.label);
    if (key === null || normalized === '') continue;
    byKey.set(key, [...(byKey.get(key) ?? []), { field, normalized }]);
  }
  return byKey;
}

const MAX_FIELD_EVIDENCE = 10;

function checkWithinPage(analysis: SampleAnalysis, page: SitePage, fields: KeyedField[]): void {
  const distinct = new Map<string, string>();
  for (const { field, normalized } of fields) {
    if (!distinct.has(normalized)) distinct.set(normalized, field.label);
  }
  if (distinct.size < 2) return;
  const labels = [...distinct.values()];
  report(
    analysis,
    page.id,
    reviewFinding(
      '11.3.1',
      'label-inconsistent',
      `Champs de même fonction avec des étiquettes différentes dans la page : ${labels.map((l) => `« ${l} »`).join(', ')}.`,
      [
        ...fields.slice(0, MAX_FIELD_EVIDENCE).map(({ field }) => element(field.selector)),
        ...labels.map((label) => excerpt('étiquette', label)),
      ],
    ),
  );
}

/** 11.3 : étiquettes cohérentes, dans la page et dans l'ensemble (spec 4.2 §9). */
export function analyzeLabelConsistency(pages: SitePages): SampleAnalysis {
  const analysis = emptyAnalysis(pages);
  for (const group of groupsOf(pages)) {
    const references = new Map<string, { pageId: string; field: KeyedField }>();
    for (const page of group) {
      cover(analysis, page.id, '11.3');
      for (const [key, fields] of fieldsByKey(page.data)) {
        checkWithinPage(analysis, page, fields);
        const reference = references.get(key);
        const [first] = fields;
        if (first === undefined) continue;
        if (reference === undefined) {
          references.set(key, { pageId: page.id, field: first });
          continue;
        }
        if (fields.some(({ normalized }) => normalized === reference.field.normalized)) continue;
        report(
          analysis,
          page.id,
          reviewFinding(
            '11.3.2',
            'label-inconsistent-across-pages',
            `Étiquette « ${first.field.label} » différente de celle du même champ sur ${reference.pageId} ` +
              `(« ${reference.field.field.label} »).`,
            [
              element(first.field.selector),
              excerpt('étiquette', first.field.label),
              excerpt(`étiquette sur ${reference.pageId}`, reference.field.field.label),
            ],
          ),
        );
      }
    }
  }
  return analysis;
}

/** Les quatre analyses réunies : critères dans l'ordre 11.3, 12.1, 12.2, 12.4, 12.5. */
export function analyzeSiteConsistency(pages: SitePages): SampleAnalysis {
  const parts = [
    analyzeLabelConsistency(pages),
    analyzeNavigationSystems(pages),
    analyzeNavigationConsistency(pages),
    analyzeAccessConsistency(pages),
  ];
  const merged = emptyAnalysis(pages);
  for (const page of pages) {
    const target = merged.pages[page.id];
    if (target === undefined) continue;
    for (const part of parts) {
      const outcome = part.pages[page.id];
      if (outcome === undefined) continue;
      target.criteria.push(...outcome.criteria);
      target.result.findings.push(...outcome.result.findings);
      target.result.notApplicable.push(...outcome.result.notApplicable);
    }
    target.result.warnings.push(...page.data.warnings);
  }
  merged.warnings = parts.flatMap((part) => part.warnings);
  return merged;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
