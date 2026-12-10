import {
  PAGE_TYPES,
  type AuditPlan,
  type PageType,
  type PlannedPage,
  type StoredAudit,
} from '@a11y-auditor/core/store';

/** Une ligne « page » du formulaire, telle que saisie. */
export interface AuditFormPage {
  url: string;
  label: string;
  /** Valeur de la liste (`autre` par défaut). */
  type: string;
}

/** Champs du formulaire « Nouvel audit » / « Modifier », tels que saisis (spec 5.2, §6.1). */
export interface AuditFormFields {
  name: string;
  auditor: string;
  /** Case « Ne pas utiliser l'IA ». */
  noAi: boolean;
  pages: AuditFormPage[];
}

/** Erreur rattachée à un champ : `fieldId` est l'identifiant du champ dans la page. */
export interface FieldError {
  fieldId: string;
  message: string;
}

export interface DraftValues {
  name: string;
  auditor?: string;
  plan: AuditPlan;
  useAi: boolean;
}

export type AuditFormResult =
  { ok: true; draft: DraftValues } | { ok: false; errors: FieldError[] };

/** Lignes de pages affichées au départ. */
export const INITIAL_PAGE_ROWS = 5;

/** Pages d'un plan au plus (comme `parseAuditPlan`). */
const MAX_PAGES = 50;
const MAX_NAME_LENGTH = 200;
const MAX_AUDITOR_LENGTH = 100;
const MAX_LABEL_LENGTH = 200;
const DEFAULT_TYPE = 'autre';

const blankPage = (): AuditFormPage => ({ url: '', label: '', type: DEFAULT_TYPE });

/** Formulaire vierge : lignes vides, type « autre ». */
export function emptyAuditForm(): AuditFormFields {
  return { name: '', auditor: '', noAi: false, pages: padRows([]) };
}

/** Lignes complétées jusqu'à `INITIAL_PAGE_ROWS`. */
function padRows(pages: readonly AuditFormPage[]): AuditFormPage[] {
  return [
    ...pages,
    ...Array.from({ length: Math.max(0, INITIAL_PAGE_ROWS - pages.length) }, blankPage),
  ];
}

function stringField(formData: FormData, name: string): string | undefined {
  const value = formData.get(name);
  return typeof value === 'string' ? value : undefined;
}

/** Champs lus dans l'envoi du formulaire (`name`, `auditor`, `noAi`, `page-<n>-url|label|type`). */
export function readAuditForm(formData: FormData): AuditFormFields {
  const pages: AuditFormPage[] = [];
  for (let index = 0; index < MAX_PAGES; index++) {
    const url = stringField(formData, `page-${index}-url`);
    const label = stringField(formData, `page-${index}-label`);
    const type = stringField(formData, `page-${index}-type`);
    if (url === undefined && label === undefined && type === undefined) continue;
    while (pages.length < index) pages.push(blankPage());
    pages.push({ url: url ?? '', label: label ?? '', type: type ?? DEFAULT_TYPE });
  }
  return {
    name: stringField(formData, 'name') ?? '',
    auditor: stringField(formData, 'auditor') ?? '',
    noAi: formData.has('noAi'),
    pages,
  };
}

const INVALID_URL =
  'Adresse invalide : saisissez une adresse complète, commençant par https:// ou http://.';

function isWebUrl(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const { protocol } = new URL(value);
  return protocol === 'https:' || protocol === 'http:';
}

const isPageType = (value: string): value is PageType =>
  (PAGE_TYPES as readonly string[]).includes(value);

/** Erreurs du nom et de l'auditeur. */
function headerErrors(name: string, auditor: string): FieldError[] {
  const errors: FieldError[] = [];
  if (name === '') errors.push({ fieldId: 'name', message: 'Indiquez le nom de l’audit.' });
  else if (name.length > MAX_NAME_LENGTH) {
    errors.push({
      fieldId: 'name',
      message: `Le nom de l’audit ne doit pas dépasser ${MAX_NAME_LENGTH} caractères.`,
    });
  }
  if (auditor.length > MAX_AUDITOR_LENGTH) {
    errors.push({
      fieldId: 'auditor',
      message: `Le nom de l’auditeur ou de l’auditrice ne doit pas dépasser ${MAX_AUDITOR_LENGTH} caractères.`,
    });
  }
  return errors;
}

/** Pages saisies (lignes vides ignorées) et erreurs, champ par champ dans l'ordre du formulaire. */
function pageErrors(pages: readonly AuditFormPage[]): {
  planned: PlannedPage[];
  errors: FieldError[];
} {
  const errors: FieldError[] = [];
  const planned: PlannedPage[] = [];
  const firstRow = new Map<string, number>();
  let filled = 0;
  pages.forEach((row, index) => {
    const url = row.url.trim();
    const label = row.label.trim();
    if (url === '' && label === '') return;
    filled++;
    const field = (name: string) => `page-${index}-${name}`;
    if (filled > MAX_PAGES) {
      // Une seule erreur, sur la première ligne en trop.
      if (filled === MAX_PAGES + 1) {
        errors.push({ fieldId: field('url'), message: `${MAX_PAGES} pages au plus.` });
      }
      return;
    }
    const rowErrors: FieldError[] = [];
    if (url === '') {
      rowErrors.push({ fieldId: field('url'), message: 'Indiquez l’adresse de cette page.' });
    } else if (!isWebUrl(url)) {
      rowErrors.push({ fieldId: field('url'), message: INVALID_URL });
    } else if (firstRow.has(url)) {
      rowErrors.push({
        fieldId: field('url'),
        message: `Adresse déjà présente (page ${(firstRow.get(url) ?? 0) + 1}).`,
      });
    } else firstRow.set(url, index);
    if (label.length > MAX_LABEL_LENGTH) {
      rowErrors.push({
        fieldId: field('label'),
        message: `Le libellé ne doit pas dépasser ${MAX_LABEL_LENGTH} caractères.`,
      });
    }
    if (!isPageType(row.type)) {
      rowErrors.push({ fieldId: field('type'), message: 'Type de page inconnu.' });
    }
    errors.push(...rowErrors);
    if (rowErrors.length === 0 && isPageType(row.type)) {
      planned.push({ url, ...(label === '' ? {} : { label }), type: row.type });
    }
  });
  if (planned.length === 0 && errors.length === 0) {
    errors.push({ fieldId: 'page-0-url', message: 'Indiquez l’adresse d’au moins une page.' });
  }
  return { planned, errors };
}

/** Validation (mêmes règles que `parseAuditPlan`, messages par champ) ; lignes vides ignorées. */
export function parseAuditForm(fields: AuditFormFields): AuditFormResult {
  const name = fields.name.trim();
  const auditor = fields.auditor.trim();
  const { planned, errors: rowErrors } = pageErrors(fields.pages);
  const errors = [...headerErrors(name, auditor), ...rowErrors];
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    draft: {
      name,
      ...(auditor === '' ? {} : { auditor }),
      plan: { pages: planned },
      useAi: !fields.noAi,
    },
  };
}

/** Lignes à afficher : saisies gardées en place, complétées jusqu'à 5, une de plus sur demande, 50 au plus. */
export function formRows(
  fields: AuditFormFields,
  options: { addPage?: boolean } = {},
): AuditFormPage[] {
  const rows = padRows(fields.pages);
  if (options.addPage === true && rows.length < MAX_PAGES) rows.push(blankPage());
  return rows;
}

/** Formulaire prérempli depuis un audit (« Modifier »). */
export function auditFormFrom(audit: StoredAudit): AuditFormFields {
  return {
    name: audit.name ?? '',
    auditor: audit.auditor ?? '',
    noAi: !audit.useAi,
    pages: padRows(
      audit.plan.pages.map((planned) => ({
        url: planned.url,
        label: planned.label ?? '',
        type: planned.type ?? DEFAULT_TYPE,
      })),
    ),
  };
}
