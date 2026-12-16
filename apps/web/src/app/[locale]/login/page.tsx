import { getLocale } from 'next-intl/server';
import { returnPath } from '@/auth/login-params';
import { LoginScreen } from '@/features/login/login-screen';

export default async function LoginPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ callbackUrl?: string; error?: string }>;
}>) {
  const [{ callbackUrl, error }, locale] = await Promise.all([searchParams, getLocale()]);
  return <LoginScreen callbackUrl={returnPath(callbackUrl, locale)} failed={error !== undefined} />;
}
