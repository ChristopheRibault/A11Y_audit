import { expect } from 'vitest';
import type { z } from 'zod';

/** Cas refusé décrit dans une fixture JSON : la valeur et le chemin (et éventuellement le code) de l'erreur attendue. */
export interface InvalidCase {
  case: string;
  path: (string | number)[];
  code?: string;
  value: unknown;
}

/** Vérifie que la valeur est refusée, et qu'au moins une erreur porte sur le chemin attendu (et le code, s'il est donné). */
export function expectRejectedAt(schema: z.ZodType, { value, path, code }: InvalidCase): void {
  const result = schema.safeParse(value);
  expect(result.success).toBe(false);
  const issues = (result.error?.issues ?? []).map((issue) => ({
    path: issue.path,
    code: issue.code,
  }));
  expect(issues).toContainEqual(
    code === undefined ? expect.objectContaining({ path }) : { path, code },
  );
}
