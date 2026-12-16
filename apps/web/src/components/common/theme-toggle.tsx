'use client';

import { Monitor, Moon, Sun } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import { applyTheme, systemIsDark, useTheme } from '@/lib/apply-appearance';
import { nextTheme, type Theme } from '@/lib/theme';

const ICON = { light: Sun, dark: Moon, system: Monitor } as const;

/** `initial` comes from the cookie the server already used for <html class>. */
export function ThemeToggle({ initial }: Readonly<{ initial: Theme }>) {
  const t = useTranslations('Theme');
  const theme = useTheme(initial);
  const Icon = ICON[theme];
  return (
    <Button
      type="button"
      variant="outline"
      size="icon"
      // No pressed state for `system`: whether it is dark then is up to the operating system.
      aria-pressed={theme === 'system' ? undefined : theme === 'dark'}
      aria-label={t('toggle')}
      data-testid="theme-toggle"
      onClick={() => applyTheme(nextTheme(theme, systemIsDark()))}
    >
      <Icon aria-hidden />
    </Button>
  );
}
