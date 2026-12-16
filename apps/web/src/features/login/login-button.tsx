'use client';

import { ArrowRight } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { signIn } from 'next-auth/react';
import { Button } from '@/components/ui/button';

/** `callbackUrl` is already a safe same-site path (returnPath). */
export function LoginButton({ callbackUrl }: Readonly<{ callbackUrl: string }>) {
  const t = useTranslations('Login');
  return (
    <Button
      data-testid="login"
      className="h-11 w-full text-base font-semibold"
      onClick={() => signIn('keycloak', { callbackUrl })}
    >
      {t('signIn')}
      <ArrowRight aria-hidden />
    </Button>
  );
}
