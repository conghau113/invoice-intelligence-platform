import { describe, expect, it } from 'vitest';
import { returnPath, safeAlias, safePath } from './login-params';

describe('safePath', () => {
  it.each(['/dashboard', '/documents/1', '/a-b/c.d'])('keeps %s', (p) =>
    expect(safePath(p)).toBe(p),
  );
  it.each([
    '//evil.com',
    '/\\evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '/a?b=1',
    '',
    undefined,
  ])('falls back to /dashboard for %s', (p) => expect(safePath(p)).toBe('/dashboard'));
});

describe('safeAlias', () => {
  it('accepts organization aliases', () => expect(safeAlias('globex-2')).toBe('globex-2'));
  it.each(['a b', 'acme organization:*', 'ACME', 'a;b', '', 'x'.repeat(65), undefined])(
    'rejects %s',
    (a) => expect(safeAlias(a)).toBeUndefined(),
  );
});

describe('returnPath', () => {
  it.each([
    ['/vi/documents', 'en', '/en/documents'],
    ['/vi/documents', 'vi', '/vi/documents'],
    ['/dashboard', 'en', '/en/dashboard'],
    ['/vi', 'en', '/en'],
    [undefined, 'vi', '/vi/dashboard'],
    ['//evil.example', 'vi', '/vi/dashboard'],
    ['https://evil.example/vi/documents', 'en', '/en/dashboard'],
    ['/vi//evil.example', 'en', '/en//evil.example'],
  ])('%s in %s -> %s', (from, locale, to) => expect(returnPath(from, locale)).toBe(to));
});
