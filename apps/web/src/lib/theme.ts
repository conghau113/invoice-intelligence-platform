// Theme lives in a cookie so the server can put the class on <html> before first paint (no flash).
// `system` follows the operating system with CSS alone (prefers-color-scheme in tokens.css and the
// `dark` variant in globals.css), so no script has to run before paint.
export const THEME_COOKIE = 'theme';
export const THEMES = ['light', 'dark', 'system'] as const;
export type Theme = (typeof THEMES)[number];

/** Only the exact values are accepted, anything else is light: the cookie is user-controlled input. */
export function parseTheme(value: string | undefined): Theme {
  return THEMES.find((t) => t === value) ?? 'light';
}

/** Class on <html>: none for light, `dark` or `system` otherwise. */
export function themeClass(theme: Theme): string | undefined {
  return theme === 'light' ? undefined : theme;
}

/** The header toggle flips what is on screen: from `system` it picks the opposite of the system. */
export function nextTheme(theme: Theme, systemIsDark: boolean): Theme {
  const shown = theme === 'system' ? (systemIsDark ? 'dark' : 'light') : theme;
  return shown === 'dark' ? 'light' : 'dark';
}

/** `secure` on https; not on http://localhost, where some browsers would drop the cookie. */
export function themeCookie(theme: Theme, secure: boolean): string {
  return `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax${secure ? '; secure' : ''}`;
}
