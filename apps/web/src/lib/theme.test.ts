import { describe, expect, it } from 'vitest';
import { nextTheme, parseTheme, themeClass, themeCookie } from './theme';

describe('theme', () => {
  it.each([
    ['dark', 'dark'],
    ['light', 'light'],
    ['system', 'system'],
    [undefined, 'light'],
    ['DARK', 'light'],
    ['system ', 'light'],
    ['"><script>', 'light'],
  ])('parseTheme(%s) = %s', (input, expected) => {
    expect(parseTheme(input)).toBe(expected);
  });

  it('puts a class on <html> only for dark and system', () => {
    expect(themeClass('light')).toBeUndefined();
    expect(themeClass('dark')).toBe('dark');
    expect(themeClass('system')).toBe('system');
  });

  it('toggles what is on screen, also from system', () => {
    expect(nextTheme('light', true)).toBe('dark');
    expect(nextTheme('dark', false)).toBe('light');
    expect(nextTheme('system', true)).toBe('light');
    expect(nextTheme('system', false)).toBe('dark');
  });

  it('serialises as a lax, year-long cookie', () => {
    expect(themeCookie('system', false)).toBe(
      'theme=system; path=/; max-age=31536000; samesite=lax',
    );
    expect(themeCookie('dark', true)).toBe(
      'theme=dark; path=/; max-age=31536000; samesite=lax; secure',
    );
  });
});
