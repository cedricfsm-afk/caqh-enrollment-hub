import { expect, test } from '@playwright/test';
import { setUp } from './setup';

const SHOTS = process.env.SHOTS_DIR;

test('terms, help and the check-with-the-payer notes', async ({ page }) => {
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
  await page.goto('/');
  await page.getByRole('button', { name: 'Read them' }).click();
  await expect(page.getByRole('dialog', { name: 'Terms and privacy' })).toContainText('Your records stay on your computer.');
  await shot('1-terms');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await setUp(page, 'safety net pass');
  // Agreed at setup, so nobody is asked again.
  await expect(page.getByRole('button', { name: 'Read and agree' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Load sample data' }).click();
  await expect(page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Rivera/ })).toBeVisible();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await shot('2-settings');
  await page.getByRole('button', { name: 'Help and Report a Problem' }).click();
  const help = page.getByRole('dialog', { name: 'Help' });
  await expect(help.getByLabel('Problem report', { exact: true })).toContainText(/Records: \d+ providers/);
  await expect(help.getByLabel('Problem report', { exact: true })).not.toContainText('SAMPLE');
  await shot('3-help');
  const download = page.waitForEvent('download');
  await help.getByRole('button', { name: 'Save as a file' }).click();
  expect((await download).suggestedFilename()).toBe('providerkeep-problem-report.txt');
  await help.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Forms & Exports' }).click();
  await page.getByRole('button', { name: /Roster Export/ }).click();
  await expect(page.getByText('Check with the payer before you send a roster.')).toBeVisible();
  await shot('4-roster');
});

test('a phone gets a warning before setup', async ({ browser }) => {
  const page = await (await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1' })).newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Open ProviderKeep on a computer' })).toBeVisible();
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-phone.png` });
});

test('when the browser refuses the database, the error screen shows instead of a blank page', async ({ page }) => {
  await page.addInitScript(() => { IDBFactory.prototype.open = () => { throw new DOMException('refused', 'SecurityError'); }; });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Something went wrong' })).toBeVisible();
  await page.getByText('If it keeps happening').click();
  await expect(page.getByLabel('Problem report', { exact: true })).toContainText('Last error:');
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/6-error.png` });
});
