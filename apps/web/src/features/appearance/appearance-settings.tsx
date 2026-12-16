'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { applyPalette, applyTheme, usePalette, useTheme } from '@/lib/apply-appearance';
import { PALETTES, type Palette } from '@/lib/palette';
import { themeClass, THEMES, type Theme } from '@/lib/theme';
import { cn } from '@/lib/utils';

const MODE_ICON = { light: Sun, dark: Moon, system: Monitor } as const;
// Swatches show each palette with its own tokens: the element carries that palette's id (and the
// current mode class), so tokens.css gives it that palette's values. No colour is written here.
const SWATCH = ['bg-background', 'bg-primary', 'bg-nav-active', 'bg-accent'] as const;

function Choice({
  name,
  value,
  checked,
  onChange,
  testId,
  children,
}: Readonly<{
  name: string;
  value: string;
  checked: boolean;
  onChange: () => void;
  testId: string;
  children: ReactNode;
}>) {
  return (
    <label
      data-testid={testId}
      className="flex cursor-pointer items-center gap-3 rounded-lg border border-border bg-card p-3 text-sm has-checked:border-link has-checked:ring-2 has-checked:ring-ring has-focus-visible:ring-2 has-focus-visible:ring-ring"
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onChange}
        className="size-4 flex-none accent-link"
      />
      {children}
    </label>
  );
}

/** Palette and light/dark/system. A choice shows at once and is kept in a cookie on this browser. */
export function AppearanceSettings({
  initialPalette,
  initialTheme,
}: Readonly<{ initialPalette: Palette; initialTheme: Theme }>) {
  const t = useTranslations('Appearance');
  const palette = usePalette(initialPalette);
  const theme = useTheme(initialTheme);

  return (
    <div className="flex flex-col gap-8">
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-base font-semibold">{t('paletteLegend')}</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {PALETTES.map((p) => (
            <Choice
              key={p}
              name="palette"
              value={p}
              checked={palette === p}
              onChange={() => applyPalette(p)}
              testId={`palette-${p}`}
            >
              <span
                aria-hidden
                data-testid={`swatch-${p}`}
                data-palette={p}
                className={cn(
                  'flex flex-none overflow-hidden rounded-md border border-border',
                  themeClass(theme),
                )}
              >
                {SWATCH.map((bg) => (
                  <span key={bg} className={cn('size-6', bg)} />
                ))}
              </span>
              <span className="font-medium">{t(`palettes.${p}`)}</span>
            </Choice>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 text-base font-semibold">{t('modeLegend')}</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {THEMES.map((m) => {
            const Icon = MODE_ICON[m];
            return (
              <Choice
                key={m}
                name="mode"
                value={m}
                checked={theme === m}
                onChange={() => applyTheme(m)}
                testId={`mode-${m}`}
              >
                <Icon aria-hidden className="size-4 text-muted-foreground" />
                <span className="font-medium">{t(`modes.${m}`)}</span>
              </Choice>
            );
          })}
        </div>
        <p className="text-sm text-muted-foreground">{t('systemHint')}</p>
      </fieldset>

      <p className="text-sm text-muted-foreground">{t('savedHint')}</p>
    </div>
  );
}
