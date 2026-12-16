import { DEMO_PASSWORD, USERS } from './support/accounts';
import { expect, test } from './support/test';

test.describe('login page', () => {
  test('picking another language keeps where the person was going, in that language', async ({
    page,
  }) => {
    await page.goto('/vi/documents');
    await expect(page).toHaveURL(/\/vi\/login\?callbackUrl=/);
    await expect(page.getByTestId('locale-vi')).toHaveAttribute('aria-current', 'true');
    await page.getByTestId('locale-en').click();
    await expect(page).toHaveURL(/\/en\/login\?callbackUrl=/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Sign in');

    await page.getByTestId('login').click();
    await page.locator('input[name="username"]').fill(USERS.viewer.email);
    await page.locator('#kc-login').click();
    await page.locator('input[name="password"]').fill(DEMO_PASSWORD);
    await page.locator('#kc-login').click();
    await expect(page).toHaveURL(/\/en\/documents$/);
  });

  test('a return address on another site is not used', async ({ page }) => {
    await page.goto('/vi/login?callbackUrl=https://evil.example/vi/documents');
    const asked = page.waitForRequest((r) => r.url().includes('/api/auth/signin/keycloak'));
    await page.waitForLoadState('networkidle');
    await page.getByTestId('login').click();
    const sent = new URLSearchParams((await asked).postData() ?? '').get('callbackUrl');
    expect(sent).toBe('/vi/dashboard');
  });

  test('a sign-in refused by the identity provider is explained, without its code', async ({
    page,
  }) => {
    await page.goto('/vi/login');
    await expect(page.getByTestId('login-failed')).toHaveCount(0);
    // What Keycloak sends back when a sign-in is cancelled.
    await page.goto('/api/auth/callback/keycloak?error=access_denied');
    await expect(page).toHaveURL(/\/vi\/login\?.*error=/);
    await expect(page.getByTestId('login-failed')).toContainText('Đăng nhập chưa thành công');
    const code = new URL(page.url()).searchParams.get('error') ?? '';
    expect(code).not.toBe('');
    await expect(page.locator('main')).not.toContainText(code);
    await expect(page.getByTestId('login')).toBeEnabled();
  });

  for (const locale of ['vi', 'en']) {
    test(`${locale}: fits a phone, and the button is on the first screen`, async ({ page }) => {
      for (const [width, height] of [
        [320, 640],
        [375, 667],
        [1024, 700],
        [1440, 900],
      ] as const) {
        await page.setViewportSize({ width, height });
        await page.goto(`/${locale}/login`);
        await expect(page.getByTestId('login')).toBeInViewport({ ratio: 1 });
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        );
        expect(overflow, `sideways scroll at ${width}px`).toBe(0);
      }
    });
  }
});
