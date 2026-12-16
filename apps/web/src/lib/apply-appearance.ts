'use client';

import { useSyncExternalStore } from 'react';
import { paletteCookie, parsePalette, type Palette } from './palette';
import { themeClass, themeCookie, THEMES, type Theme } from './theme';

// <html> is the one place that holds the current choice: the server writes it from the cookies,
// the functions below change it. The header toggle and the Appearance page both read it through the
// hooks, so they cannot disagree.
const onHttps = () => window.location.protocol === 'https:';

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function currentTheme(): Theme {
  const { classList } = document.documentElement;
  return THEMES.find((t) => t !== 'light' && classList.contains(t)) ?? 'light';
}
const currentPalette = (): Palette => parsePalette(document.documentElement.dataset.palette);

/** `initial` (from the cookie) is what the server renders and hydration starts from. */
export const useTheme = (initial: Theme): Theme =>
  useSyncExternalStore(subscribe, currentTheme, () => initial);
export const usePalette = (initial: Palette): Palette =>
  useSyncExternalStore(subscribe, currentPalette, () => initial);

/** Shows the choice at once (same <html> attributes the server sets) and keeps it in the cookie. */
export function applyTheme(theme: Theme): void {
  const html = document.documentElement;
  html.classList.remove(...THEMES);
  const cls = themeClass(theme);
  if (cls) html.classList.add(cls);
  document.cookie = themeCookie(theme, onHttps());
  notify();
}

export function applyPalette(palette: Palette): void {
  document.documentElement.dataset.palette = palette;
  document.cookie = paletteCookie(palette, onHttps());
  notify();
}

export function systemIsDark(): boolean {
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}
