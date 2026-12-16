import { describe, expect, it } from 'vitest';
import { contrastRatio } from './contrast';

// The token pairs (every palette and mode) are checked where the tokens live:
// packages/design-tokens (contrast-pairs.json, `pnpm --filter design-tokens test`).
// This file only proves the formula the browser tests (e2e/review.spec.ts) rely on.
describe('contrastRatio', () => {
  it('matches the WCAG reference values', () => {
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrastRatio('#ffffff', '#ffffff')).toBeCloseTo(1, 5);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
  });

  it('rejects a pair that is too weak (the gate can fail)', () => {
    const fails = (fg: string, bg: string, min: number) => contrastRatio(fg, bg) < min;
    expect(fails('#94a3b8', '#ffffff', 4.5)).toBe(true); // slate-400 text on white, ~2.6:1
    expect(fails('#059669', '#ffffff', 4.5)).toBe(true); // the raw skill "paid green" as text, ~3.8:1
  });

  it('refuses values that are not #rrggbb', () => {
    expect(() => contrastRatio('red', '#fff')).toThrow(RangeError);
  });
});
