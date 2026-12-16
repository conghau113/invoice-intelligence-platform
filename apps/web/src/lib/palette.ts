// Colour palette, a cookie read on the server like `theme` (no flash). The ids are the palettes of
// packages/design-tokens (tokens/themes.json); e2e/appearance.spec.ts checks each one renders.
export const PALETTE_COOKIE = 'palette';
/** In the order of the source image, light to the right. */
export const PALETTES = ['sienna', 'ochre', 'sage', 'forest', 'cream'] as const;
export type Palette = (typeof PALETTES)[number];
export const DEFAULT_PALETTE: Palette = 'sage';

/** Only the exact ids are accepted, anything else is the default: the cookie is user-controlled input. */
export function parsePalette(value: string | undefined): Palette {
  return PALETTES.find((p) => p === value) ?? DEFAULT_PALETTE;
}

/** `secure` on https; not on http://localhost, where some browsers would drop the cookie. */
export function paletteCookie(palette: Palette, secure: boolean): string {
  return `${PALETTE_COOKIE}=${palette}; path=/; max-age=31536000; samesite=lax${secure ? '; secure' : ''}`;
}
