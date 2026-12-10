// Point d'entrée léger (`@a11y-auditor/core/store`, spec 5.1) : base des audits, référentiel, libellés,
// sans navigateur ni détecteurs ni modèle de langage.
export * from './sqlite-repository.ts';
export * from './types.ts';
export * from '../referential/index.ts';
export * from '../report/labels.ts';
export * from '../artifacts/index.ts';
export type { ReportAi } from '../report/json-report.ts';
export type { CriterionVerdict, PageAggregation } from '../aggregate/index.ts';
export type {
  SampleAggregation,
  SampleAudit,
  SampleVerdict,
  PlannedPage,
  PageType,
} from '../sample/index.ts';
export { PAGE_TYPES } from '../sample/plan.ts';
export type {
  DetectorRun,
  Finding,
  Evidence,
  ProposedStatus,
  CriterionId,
} from '../model/index.ts';
