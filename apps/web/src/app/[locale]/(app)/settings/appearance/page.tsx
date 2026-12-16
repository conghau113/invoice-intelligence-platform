import { getTranslations } from 'next-intl/server';
import { cookies } from 'next/headers';
import { PageLayout } from '@/components/common/page-layout';
import { AppearanceSettings } from '@/features/appearance/appearance-settings';
import { PALETTE_COOKIE, parsePalette } from '@/lib/palette';
import { parseTheme, THEME_COOKIE } from '@/lib/theme';

// A personal preference stored in this browser: every signed-in user may open it, and it writes
// nothing to the server (so it also works on the read-only demo).
export default async function AppearancePage() {
  const t = await getTranslations('Appearance');
  const jar = await cookies();
  return (
    <PageLayout data-testid="appearance-page">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('description')}</p>
      </header>
      <AppearanceSettings
        initialPalette={parsePalette(jar.get(PALETTE_COOKIE)?.value)}
        initialTheme={parseTheme(jar.get(THEME_COOKIE)?.value)}
      />
    </PageLayout>
  );
}
