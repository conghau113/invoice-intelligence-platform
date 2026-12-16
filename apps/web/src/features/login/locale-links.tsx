import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { cn } from '@/lib/utils';

/** The login page in each language. Plain links: they work before (and without) JavaScript. */
export function LocaleLinks({ query }: Readonly<{ query: Record<string, string> }>) {
  const t = useTranslations('LanguageSwitcher');
  const current = useLocale();
  return (
    <nav aria-label={t('label')} className="flex gap-1 rounded-lg bg-muted p-1">
      {routing.locales.map((l) => (
        <Link
          key={l}
          href={{ pathname: '/login', query }}
          locale={l}
          lang={l}
          aria-current={l === current ? 'true' : undefined}
          data-testid={`locale-${l}`}
          className={cn(
            'rounded-md px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-3 focus-visible:ring-ring',
            l === current
              ? 'bg-nav-active text-nav-active-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
        >
          {t(l)}
        </Link>
      ))}
    </nav>
  );
}
