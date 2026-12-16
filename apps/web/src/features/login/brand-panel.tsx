import { FileText, MessageSquareQuote, ScanText, ShieldCheck, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'next-intl';

const POINTS = [
  { id: 'extract', icon: ScanText },
  { id: 'check', icon: ShieldCheck },
  { id: 'ask', icon: MessageSquareQuote },
] as const satisfies readonly { id: string; icon: LucideIcon }[];

/** What the product is. A short strip above the form on narrow screens, half the page from `lg`. */
export function BrandPanel() {
  const t = useTranslations('Login');
  const tShell = useTranslations('Shell');
  return (
    <section
      data-testid="brand-panel"
      className="relative flex flex-col gap-4 overflow-hidden bg-brand-panel px-6 py-6 text-brand-panel-foreground lg:justify-between lg:gap-12 lg:px-14 lg:py-12"
    >
      <FileText
        aria-hidden
        strokeWidth={0.1}
        className="pointer-events-none absolute -right-32 -bottom-28 hidden size-[32rem] opacity-20 lg:block"
      />
      <div className="relative flex items-center gap-3">
        <span className="flex size-10 flex-none items-center justify-center rounded-lg bg-brand-panel-tile">
          <FileText aria-hidden className="size-5" />
        </span>
        <span className="text-lg font-semibold">{tShell('appName')}</span>
      </div>
      <div className="relative flex max-w-lg flex-col gap-4">
        <p className="text-base font-medium text-balance lg:text-4xl lg:leading-tight lg:font-semibold">
          {t('slogan')}
        </p>
        <p className="hidden text-lg text-pretty text-brand-panel-muted lg:block">{t('intro')}</p>
        <ul className="mt-4 hidden flex-col gap-5 lg:flex">
          {POINTS.map(({ id, icon: Icon }) => (
            <li key={id} className="flex items-start gap-3">
              <span className="flex size-8 flex-none items-center justify-center rounded-md bg-brand-panel-tile">
                <Icon aria-hidden className="size-4" />
              </span>
              <span className="flex flex-col">
                <span className="font-semibold">{t(`${id}Title`)}</span>
                <span className="text-pretty text-brand-panel-muted">{t(`${id}Text`)}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
      <p className="relative text-sm text-brand-panel-muted">{t('sampleNote')}</p>
    </section>
  );
}
