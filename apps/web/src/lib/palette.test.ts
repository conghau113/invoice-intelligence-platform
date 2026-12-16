import { describe, expect, it } from 'vitest';
import { paletteCookie, parsePalette } from './palette';

describe('palette', () => {
  it.each([
    ['forest', 'forest'],
    ['cream', 'cream'],
    [undefined, 'sage'],
    ['', 'sage'],
    ['Forest', 'sage'],
    ['classic', 'sage'],
    ['<script>alert(1)</script>', 'sage'],
    ["sage'] *{}", 'sage'],
  ])('parsePalette(%s) = %s', (input, expected) => {
    expect(parsePalette(input)).toBe(expected);
  });

  it('serialises as a lax, year-long cookie', () => {
    expect(paletteCookie('ochre', false)).toBe(
      'palette=ochre; path=/; max-age=31536000; samesite=lax',
    );
    expect(paletteCookie('cream', true)).toBe(
      'palette=cream; path=/; max-age=31536000; samesite=lax; secure',
    );
  });
});
