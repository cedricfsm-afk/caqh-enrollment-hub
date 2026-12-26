import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { setUp } from './setup';

const PDF = fileURLToPath(new URL('../tests/fixtures/caqh_sample_a.pdf', import.meta.url));

test('keep a welcome letter and the plans covered once a payer approves', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'welcome pass one');
  await page.getByRole('region', { name: 'Get started' }).getByRole('button', { name: 'Load sample data' }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Rivera/ }).click();
  const row = page.locator('#payer-aetna');
  await row.getByRole('button', { name: 'Details', exact: true }).click();
  const box = page.getByRole('region', { name: 'Aetna welcome letter and plans' });
  await expect(page.getByRole('group', { name: 'Aetna enrollment details' })).toBeVisible();
  await expect(box).toHaveCount(0);
  await page.getByRole('group', { name: 'Aetna enrollment details' }).getByLabel('Status').selectOption('Approved');

  await box.getByTestId('file-Welcome Letter').setInputFiles({ name: 'aetna-welcome.pdf', mimeType: 'application/pdf', buffer: readFileSync(PDF) });
  await box.getByRole('button', { name: 'Open Welcome Letter file aetna-welcome.pdf' }).click();
  await expect(page.getByRole('dialog', { name: 'File: aetna-welcome.pdf' }).getByRole('img', { name: /page 1 of/ })).toBeVisible();
  await page.keyboard.press('Escape');

  await box.getByLabel('Plans covered', { exact: true }).last().fill('HMO, Choice POS II, Sample Plan');
  await page.keyboard.press('Enter');
  const plans = box.getByRole('list', { name: 'Plans covered' });
  await expect(plans.getByRole('listitem')).toHaveCount(3);
  await box.getByRole('button', { name: 'Remove plan Sample Plan' }).click();
  await expect(plans.getByRole('listitem')).toHaveCount(2);

  // Seen again among the provider's documents, and still there when the enrollment is removed.
  const all = page.getByRole('table', { name: 'Welcome letters' });
  await expect(all.getByRole('row', { name: /Aetna.*aetna-welcome\.pdf/ })).toBeVisible();

  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Payers' }).click();
  await expect(page.getByRole('button', { name: /SAMPLE-Rivera.*Aetna: .*Plans: HMO, Choice POS II/ })).toBeVisible();
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Provider Info' }).click();
  await row.getByRole('checkbox').click();
  await page.getByRole('alertdialog', { name: 'Confirm removal' }).getByRole('button', { name: 'Remove' }).click();
  await expect(box).toHaveCount(0);
  await expect(all.getByRole('row', { name: /Aetna/ })).toBeVisible();
});
