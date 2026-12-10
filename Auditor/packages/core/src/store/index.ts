// Point d'entrée léger (`@a11y-auditor/core/store`, spec 5.1) : base des audits, référentiel, libellés,
// sans navigateur ni détecteurs ni modèle de langage.
// Étape 5.2 : identité du moteur, à déplacer depuis le point d'entrée complet (tests rouges en attendant).
export { engine } from '../engine-identity.ts';
export * from './sqlite-repository.ts';
export * from './types.ts';
export * from '../referential/index.ts';
export * from '../report/labels.ts';
export * from '../artifacts/index.ts';
export type { ReportAi } from '../report/json-report.ts';
export type { CriterionVerdict, PageAggregation } from '../aggregate/index.ts';
export type {
  SampleAggregation,
  AuditPlan,
  SampleAudit,
  SampleVerdict,
  PlannedPage,
  PageType,
} from '../sample/index.ts';
export { PAGE_TYPES, pageIdOf } from '../sample/plan.ts';
export type {
  DetectorRun,
  Finding,
  Evidence,
  ProposedStatus,
  CriterionId,
} from '../model/index.ts';
