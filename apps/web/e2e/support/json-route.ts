import type { Page } from '@playwright/test';

/**
 * Lets the real API answer, then changes the JSON the page reads. Anything but a success goes
 * through untouched: an error body has none of the fields `change` expects.
 */
export async function changeJson<T>(
  page: Page,
  url: string,
  change: (body: T) => void,
): Promise<void> {
  await page.route(url, async (route) => {
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const json = (await response.json()) as T;
    change(json);
    return route.fulfill({ response, json });
  });
}
