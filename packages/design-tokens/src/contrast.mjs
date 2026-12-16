// WCAG 2.x contrast ratio for #rrggbb colours. apps/web/src/styles/contrast.ts holds the same
// formula for its browser tests (the web does not depend on this package; see README).
function channel(v) {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function luminance(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new RangeError(`expected #rrggbb, got ${hex}`);
  const n = Number.parseInt(m[1], 16);
  return 0.2126 * channel(n >> 16) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrastRatio(a, b) {
  const [la, lb] = [luminance(a), luminance(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/**
 * Checks [foreground, background, minimum] pairs against one theme (Map<name, hex>).
 * Returns the failures; a pair naming a token the theme lacks is a failure too.
 */
export function failingPairs(colors, pairs) {
  const failures = [];
  for (const [fg, bg, min] of pairs) {
    const a = colors.get(fg);
    const b = colors.get(bg);
    if (!a || !b) {
      failures.push({ fg, bg, min, ratio: null, reason: `missing ${a ? bg : fg}` });
      continue;
    }
    const ratio = contrastRatio(a, b);
    if (ratio < min)
      failures.push({ fg, bg, min, ratio, reason: `${ratio.toFixed(2)}:1 < ${min}:1` });
  }
  return failures;
}
