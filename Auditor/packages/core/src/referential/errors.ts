/** Le fichier du référentiel n'a pas la structure officielle attendue, ou sa numérotation est incohérente. */
export class RgaaFormatError extends Error {
  override name = 'RgaaFormatError';
}

/** Identifiant de critère absent du référentiel (erreur de programmation ou de cartographie). */
export class UnknownCriterionError extends Error {
  override name = 'UnknownCriterionError';
}
