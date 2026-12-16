import type { ReactNode } from 'react';
import '../globals.css';
import { hasLocale, NextIntlClientProvider } from 'next-intl';
import { setRequestLocale } from 'next-intl/server';
import { cookies } from 'next/headers';
import { IBM_Plex_Mono, IBM_Plex_Sans } from 'next/font/google';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { PALETTE_COOKIE, parsePalette } from '@/lib/palette';
import { parseTheme, THEME_COOKIE, themeClass } from '@/lib/theme';
import { cn } from '@/lib/utils';

// Plex Sans for text, Plex Mono for amounts and tax codes. Both ship a Vietnamese subset.
const plexSans = IBM_Plex_Sans({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-plex-sans',
});
const plexMono = IBM_Plex_Mono({
  subsets: ['latin', 'vietnamese'],
  weight: ['400', '500'],
  variable: '--font-plex-mono',
});

export const metadata = {
  title: 'Invoice Intelligence Platform',
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function RootLayout({
  children,
  params,
}: Readonly<{ children: ReactNode; params: Promise<{ locale: string }> }>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const jar = await cookies();
  const theme = parseTheme(jar.get(THEME_COOKIE)?.value);
  const palette = parsePalette(jar.get(PALETTE_COOKIE)?.value);
  return (
    <html
      lang={locale}
      data-palette={palette}
      className={cn('font-sans', plexSans.variable, plexMono.variable, themeClass(theme))}
    >
      <body>
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
