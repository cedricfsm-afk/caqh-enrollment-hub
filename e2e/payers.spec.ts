import { expect, test } from '@playwright/test';
import { setUp } from './setup';

test('an approval shows up in the billing grid, the payer speed and the directory checks', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'payers pass one');
  await page.getByRole('region', { name: 'Get started' }).getByRole('button', { name: 'Load sample data' }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Rivera/ }).click();
  const tabs = page.getByRole('navigation', { name: 'Screens' });
  await tabs.getByRole('button', { name: 'Payers' }).click();
  const grid = page.getByRole('table', { name: 'Who can bill' });
  await grid.getByRole('button', { name: /SAMPLE-Rivera.*Aetna: With the payer, Submitted/ }).click();

  // The cell opens the enrollment itself.
  const details = page.getByRole('group', { name: 'Aetna enrollment details' });
  await details.getByLabel('Status').selectOption('Loaded');
  await expect(details.getByLabel('Approved on')).not.toHaveValue('');
  await details.getByLabel('Actual effective date').fill('01-15-2024');
  await details.getByLabel('Actual effective date').blur();
  await page.getByRole('button', { name: /^Back to Payers/ }).click();
  await expect(grid.getByRole('button', { name: /SAMPLE-Rivera.*Aetna: Can bill, Since 01-15-2024/ })).toBeVisible();
  await page.getByLabel('Visit on').fill('01-01-2024');
  await page.getByLabel('Visit on').blur();
  await expect(grid.getByRole('button', { name: /SAMPLE-Rivera.*Aetna: Starts later/ })).toBeVisible();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download Excel' }).click()]);
  expect(file.suggestedFilename()).toBe('who-can-bill-2024-01-01.xlsx');

  await page.getByRole('button', { name: 'Payer Speed' }).click();
  await expect(page.getByRole('table', { name: 'Payer speed' }).getByRole('row', { name: /^Aetna 14 days 1 request/ })).toBeVisible();

  await tabs.getByRole('button', { name: /Today/ }).click();
  await page.getByRole('region', { name: 'Monthly checks' }).getByRole('button', { name: 'Open list' }).click();
  await page.getByRole('button', { name: /^Mark Aetna, .* checked$/ }).click();
  await expect(page.getByRole('row', { name: /Aetna/ })).not.toContainText('Never');
  await tabs.getByRole('button', { name: /Today/ }).click();
  await expect(page.getByRole('region', { name: 'Monthly checks' })).toContainText('All 1 checked in time');
});
