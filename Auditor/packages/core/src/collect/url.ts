/** URL auditable (`http:` ou `https:`), normalisée ; `undefined` sinon. */
export function parseAuditUrl(input: string): URL | undefined {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return undefined;
  }
  return url.protocol === 'http:' || url.protocol === 'https:' ? url : undefined;
}
