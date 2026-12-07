import { describe, expect, it } from 'vitest';
import { parseAuditUrl } from './index.ts';

describe('parseAuditUrl', () => {
  it.each([
    ['https://www.example.fr/', 'https://www.example.fr/'],
    ['http://127.0.0.1:8080/page.html', 'http://127.0.0.1:8080/page.html'],
    ['https://example.fr/chemin?q=1#ancre', 'https://example.fr/chemin?q=1#ancre'],
    ['HTTPS://EXAMPLE.FR', 'https://example.fr/'],
  ])('accepte %s', (input, href) => {
    expect(parseAuditUrl(input)?.href).toBe(href);
  });

  it.each([
    '',
    'pas une url',
    'example.fr',
    '/chemin/relatif',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'data:text/html,<title>x</title>',
    'ftp://example.fr/',
    'about:blank',
  ])('refuse %j', (input) => {
    expect(parseAuditUrl(input)).toBeUndefined();
  });
});
