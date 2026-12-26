import { expect, test, type Page } from '@playwright/test';
import { setUp } from './setup';

const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name });
const top = (page: Page, css: string) => page.locator(css).evaluate((e) => e.scrollTop);

test('Back returns to the same spot, also with the browser button, after a lock and after a reload', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto('/');
  await setUp(page, 'going back pass');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  const roster = page.getByRole('navigation', { name: 'Provider roster' });
  await roster.getByRole('button', { name: /SAMPLE-Okafor/ }).click();
  // The sample data arrives in steps. What lands above the spot later would change its number.
  await expect(page.locator('.setup-card li.done').filter({ hasText: 'Import existing enrollments' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('provider-state')).toContainText('Enrollments:');
  await page.getByRole('button', { name: 'Education & work' }).click();
  await page.getByRole('button', { name: 'Go to Work history' }).click();
  const heading = page.getByRole('heading', { level: 2, name: /SAMPLE-Okafor/ });
  await expect.poll(() => top(page, '.center')).toBeGreaterThan(400);
  // The smooth jump has ended once the page stands still.
  let spot = -1;
  await expect.poll(async () => {
    const before = spot;
    spot = await top(page, '.center');
    return spot === before;
  }, { intervals: [500] }).toBe(true);

  // The browser's own Back and Forward.
  await tab(page, 'Expirations').click();
  await page.getByLabel('Search').fill('Rivera');
  await page.goBack();
  await expect(heading).toBeVisible();
  await expect.poll(() => top(page, '.center')).toBe(spot);
  await page.goForward();
  await expect(page.getByLabel('Search')).toHaveValue('Rivera');

  // A tab returns to the spot too.
  await tab(page, 'Provider Info').click();
  await expect.poll(() => top(page, '.center')).toBe(spot);

  // From Today to the record and back.
  await tab(page, 'Today').click();
  await page.getByRole('region', { name: 'Do now' }).getByRole('button', { name: /^Open / }).first().click();
  await expect(tab(page, 'Today')).not.toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Back to Today' }).click();
  await expect(tab(page, 'Today')).toHaveAttribute('aria-current', 'page');
  await page.getByRole('button', { name: 'Back to Provider Info: SAMPLE-Okafor, Daniel' }).click();
  await expect.poll(() => top(page, '.center')).toBe(spot);

  const unlock = async () => {
    await page.getByLabel('Passcode').fill('going back pass');
    await page.getByRole('button', { name: 'Unlock' }).click();
    await expect(heading).toBeVisible();
  };
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await unlock();
  await expect.poll(() => top(page, '.center')).toBe(spot);
  await page.reload();
  await unlock();
  await page.goBack();
  await expect(tab(page, 'Expirations')).toHaveAttribute('aria-current', 'page');
});

test('leaving a box with the browser Back saves what was typed', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'going back pass');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await tab(page, 'Expirations').click();
  await tab(page, 'Provider Info').click();
  await page.getByLabel(/^CAQH ID/).fill('90000099');
  await page.goBack();
  await page.goForward();
  await expect(page.getByLabel(/^CAQH ID/)).toHaveValue('90000099');
});
