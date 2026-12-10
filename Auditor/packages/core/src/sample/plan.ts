import { z } from 'zod';

/** Pages obligatoires de l'échantillon (méthode officielle), ou `autre`. */
export const PAGE_TYPES = [
  'accueil',
  'contact',
  'mentions-legales',
  'accessibilite',
  'plan-du-site',
  'aide',
  'authentification',
  'autre',
] as const;
export type PageType = (typeof PAGE_TYPES)[number];

/** Borne de prudence du nombre de pages d'un plan. */
export const MAX_PLAN_PAGES = 50;

export interface PlannedPage {
  url: string;
  label?: string;
  type?: PageType;
  /** Ensemble de pages (spec 4.2) ; absent : l'ensemble par défaut, `site`. */
  group?: string;
}

export interface AuditPlan {
  pages: PlannedPage[];
}

export type ParsedPlan = { ok: true; plan: AuditPlan } | { ok: false; message: string };

const plannedPageSchema = z.strictObject({
  url: z.url({ protocol: /^https?$/ }),
  label: z.string().trim().min(1).optional(),
  type: z.enum(PAGE_TYPES).optional(),
  group: z.string().trim().min(1).max(50).optional(),
});

const auditPlanSchema = z.strictObject({
  pages: z
    .array(plannedPageSchema)
    .min(1, 'au moins une page')
    .superRefine((pages, ctx) => {
      if (pages.length > MAX_PLAN_PAGES) {
        ctx.addIssue({
          code: 'custom',
          message: `${MAX_PLAN_PAGES} pages au plus (${pages.length} reçues)`,
        });
        return;
      }
      const firstIndex = new Map<string, number>();
      pages.forEach((page, index) => {
        const first = firstIndex.get(page.url);
        if (first === undefined) {
          firstIndex.set(page.url, index);
        } else {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'url'],
            message: `adresse déjà présente (${pageIdOf(first)})`,
          });
        }
      });
    }),
});

/** Plan lu d'un fichier (JSON déjà analysé) : validé, ou message d'erreur en français. */
export function parseAuditPlan(raw: unknown): ParsedPlan {
  const parsed = auditPlanSchema.safeParse(raw);
  if (parsed.success) return { ok: true, plan: parsed.data };
  const details = parsed.error.issues
    .map((issue) => `${issue.path.join('.') || '(racine)'} : ${issue.message}`)
    .join(' ; ');
  return { ok: false, message: `Plan d'audit invalide : ${details}.` };
}

/** Plan sans libellés à partir d'adresses (arguments de la CLI). */
export function planFromUrls(urls: readonly string[]): ParsedPlan {
  return parseAuditPlan({ pages: urls.map((url) => ({ url })) });
}

/** `page-1`, `page-2`… selon la position (à partir de 0). */
export function pageIdOf(index: number): string {
  return `page-${index + 1}`;
}
