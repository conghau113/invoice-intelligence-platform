import type { Page } from '@playwright/test';
import { login } from './support/login';
import { expect, test } from './support/test';

const PALETTES = ['sienna', 'ochre', 'sage', 'forest', 'cream'] as const;
const html = (page: Page) => page.locator('html');
/** What the browser actually resolved, not what the markup says. */
const resolved = (page: Page) =>
  page.evaluate(() => {
    const style = getComputedStyle(document.documentElement);
    return {
      primary: style.getPropertyValue('--primary').trim(),
      background: getComputedStyle(document.body).backgroundColor,
    };
  });

async function openAppearance(page: Page) {
  await page.getByTestId('nav-appearance').click();
  await expect(page).toHaveURL(/\/vi\/settings\/appearance$/);
  await expect(page.getByTestId('appearance-page')).toBeVisible();
}

test.describe('appearance (palette and mode)', () => {
  test('every palette renders its own colours, applies at once and survives a reload', async ({
    page,
  }) => {
    await login(page, 'viewer');
    await expect(html(page)).toHaveAttribute('data-palette', 'sage');
    await openAppearance(page);
    await expect(page.getByTestId('palette-sage').getByRole('radio')).toBeChecked();

    const seen = new Map<string, string>();
    for (const p of PALETTES) {
      await page.getByTestId(`palette-${p}`).click();
      await expect(html(page)).toHaveAttribute('data-palette', p);
      seen.set(p, (await resolved(page)).primary);
    }
    // Five palettes, five different primaries: none falls back to another one's block.
    expect(new Set(seen.values()).size).toBe(PALETTES.length);

    await page.getByTestId('palette-forest').click();
    await page.reload();
    await expect(html(page)).toHaveAttribute('data-palette', 'forest');
    await expect(page.getByTestId('palette-forest').getByRole('radio')).toBeChecked();
    expect((await resolved(page)).primary).toBe(seen.get('forest'));
  });

  test('dark and follow-the-system modes, kept after a reload', async ({ page }) => {
    await login(page, 'viewer');
    await openAppearance(page);
    const light = await resolved(page);

    await page.getByTestId('mode-dark').click();
    await expect(html(page)).toHaveClass(/\bdark\b/);
    const dark = await resolved(page);
    expect(dark.background).not.toBe(light.background);

    await page.getByTestId('mode-system').click();
    await expect(html(page)).toHaveClass(/\bsystem\b/);
    await expect(html(page)).not.toHaveClass(/\bdark\b/);
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await resolved(page)).toEqual(dark);
    await page.emulateMedia({ colorScheme: 'light' });
    expect(await resolved(page)).toEqual(light);

    await page.reload();
    await expect(html(page)).toHaveClass(/\bsystem\b/);
    await expect(page.getByTestId('mode-system').getByRole('radio')).toBeChecked();
  });

  test('header toggle and page stay in step; swatches show each palette in the chosen mode', async ({
    page,
  }) => {
    await login(page, 'viewer');
    await openAppearance(page);
    const radio = (mode: string) => page.getByTestId(`mode-${mode}`).getByRole('radio');
    // Second cell of a swatch is bg-primary: compare with what that palette gives the page itself.
    const swatches = () =>
      page.evaluate(
        (ids) =>
          ids.map((p) => {
            const cell = document.querySelector(`[data-testid="swatch-${p}"]`)?.children[1];
            return cell ? getComputedStyle(cell).backgroundColor : null;
          }),
        PALETTES,
      );

    const light = await swatches();
    expect(new Set(light).size).toBe(PALETTES.length);
    expect(light).not.toContain(null);

    await page.getByTestId('theme-toggle').click();
    await expect(radio('dark')).toBeChecked();
    const dark = await swatches();
    expect(new Set(dark).size).toBe(PALETTES.length);
    dark.forEach((colour, i) => expect(colour).not.toBe(light[i]));

    await page.getByTestId('mode-light').click();
    await expect(page.getByTestId('theme-toggle')).toHaveAttribute('aria-pressed', 'false');
    expect(await swatches()).toEqual(light);

    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await swatches()).toEqual(light); // the system is dark, but light was chosen
    await page.getByTestId('mode-system').click();
    expect(await swatches()).toEqual(dark);
    // The toggle flips what is on screen: dark because of the system, so it picks light.
    await page.getByTestId('theme-toggle').click();
    await expect(radio('light')).toBeChecked();
  });

  test('forged cookies fall back to the defaults', async ({ page, context, baseURL }) => {
    await login(page, 'viewer');
    await context.addCookies([
      { name: 'palette', value: '<script>alert(1)</script>', url: baseURL },
      { name: 'theme', value: '"><img>', url: baseURL },
    ]);
    await page.reload();
    await expect(html(page)).toHaveAttribute('data-palette', 'sage');
    await expect(html(page)).not.toHaveClass(/\b(dark|system)\b/);
  });
});
