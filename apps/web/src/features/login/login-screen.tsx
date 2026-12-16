import { CircleAlert, LockKeyhole } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { BrandPanel } from './brand-panel';
import { LocaleLinks } from './locale-links';
import { LoginButton } from './login-button';

/** `failed`: Auth.js sent the person back here. Its error code is for logs, not for them. */
export function LoginScreen({
  callbackUrl,
  failed,
}: Readonly<{ callbackUrl: string; failed: boolean }>) {
  const t = useTranslations('Login');
  return (
    <main className="grid min-h-dvh grid-rows-[auto_1fr] bg-background lg:grid-cols-2 lg:grid-rows-1">
      <BrandPanel />
      <div className="flex flex-col gap-6 px-4 py-6 sm:px-12 lg:py-10">
        <div className="self-end">
          <LocaleLinks query={{ callbackUrl }} />
        </div>
        <div className="flex flex-1 items-start justify-center sm:items-center">
          <div className="flex w-full max-w-md flex-col gap-6 rounded-xl border border-border bg-card p-6 text-card-foreground shadow-sm sm:p-10">
            <div className="flex flex-col gap-2">
              <h1 className="text-2xl font-semibold">{t('title')}</h1>
              <p className="text-muted-foreground">{t('hint')}</p>
            </div>
            {failed && (
              <div
                role="alert"
                data-testid="login-failed"
                className="flex items-start gap-2 rounded-lg bg-danger-soft p-3 text-sm text-danger-soft-foreground"
              >
                <CircleAlert aria-hidden className="mt-0.5 size-4 flex-none" />
                <div>
                  <p className="font-semibold">{t('failedTitle')}</p>
                  <p className="text-pretty">{t('failedHint')}</p>
                </div>
              </div>
            )}
            <LoginButton callbackUrl={callbackUrl} />
            <p className="flex items-start gap-2 border-t border-border pt-5 text-sm text-muted-foreground">
              <LockKeyhole aria-hidden className="mt-0.5 size-4 flex-none" />
              {t('passwordNote')}
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
