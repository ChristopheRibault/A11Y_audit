import type { ReportAi } from '@a11y-auditor/core/store';

/** « 10 décembre 2026 » dans le fuseau donné. */
export function formatDay(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone,
  }).format(new Date(iso));
}

/** « 10 décembre 2026 à 13:00 » dans le fuseau donné. */
export function formatDateTime(iso: string, timeZone: string): string {
  const time = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone,
  }).format(new Date(iso));
  return `${formatDay(iso, timeZone)} à ${time}`;
}

/** Nom de l'audit, sinon « Audit du <date> ». */
export function auditTitle(name: string | null, createdAt: string, timeZone: string): string {
  return name ?? `Audit du ${formatDay(createdAt, timeZone)}`;
}

/** « 0 critère décidé sur 212 », « 2 critères décidés sur 212 ». */
export function progressLabel(decided: number, total: number): string {
  const s = decided > 1 ? 's' : '';
  return `${decided} critère${s} décidé${s} sur ${total}`;
}

/** « 3 pages (2 auditées, 1 non auditable) », « 2 pages », « 1 page ». */
export function pagesLabel(count: number, failed: number): string {
  const pages = `${count} page${count > 1 ? 's' : ''}`;
  if (failed === 0) return pages;
  const audited = count - failed;
  return `${pages} (${audited} auditée${audited > 1 ? 's' : ''}, ${failed} non auditable${failed > 1 ? 's' : ''})`;
}

/** Montant en dollars : quatre décimales au plus, virgule décimale. */
function dollars(amount: number): string {
  return `${amount.toLocaleString('fr-FR', { maximumFractionDigits: 4 })} $`;
}

/** « fake mini, 0,0123 $ dépensés sur 1 $ », ou « Non utilisée ». */
export function aiLabel(ai: ReportAi | null): string {
  if (ai === null) return 'Non utilisée';
  return `${ai.provider} ${ai.model}, ${dollars(ai.spentUsd)} dépensés sur ${dollars(ai.maxUsd)}`;
}
