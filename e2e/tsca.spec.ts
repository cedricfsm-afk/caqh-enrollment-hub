import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';

// The blank Texas Standardized Credentialing Application (public form, no personal data).
const TSCA = fileURLToPath(new URL('../tests/fixtures/tsca_blank.pdf', import.meta.url));

test('TSCA: recognized, mapped from CAQH data, SSN left unmapped, fills', async ({ browser }) => {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto('/');
  await page.getByLabel('New passcode').fill('tsca test pass');
  await page.getByLabel('Confirm passcode').fill('tsca test pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  const scr = page.getByRole('region', { name: 'PDF form filler' });
  await scr.locator('input[type=file]').setInputFiles(TSCA);
  await expect(scr.getByRole('status')).toContainText('fillable fields');
  await expect(scr.getByRole('status')).toContainText('Texas Standardized Credentialing Application');
  await expect(scr.getByLabel('Source for LAST NAME_1')).toHaveValue('provider.legal_last_name');
  await expect(scr.getByLabel('Source for SOCIAL SECURITY NUMBER_1')).toHaveValue('');
  await expect(scr.getByRole('note', { name: 'Auto-suggested matches' })).toContainText('matched automatically');
  await expect(scr.getByText('FULL SSN')).toHaveCount(0);

  await scr.getByLabel('Location (for location / assignment fields)').selectOption({ label: 'SAMPLE Lone Star – North Austin' });
  await scr.getByRole('group', { name: 'Providers to generate' }).getByRole('checkbox').nth(1).check();
  const [dl] = await Promise.all([page.waitForEvent('download'), scr.getByRole('button', { name: 'Generate PDF' }).click()]);
  const doc = await PDFDocument.load(readFileSync(await dl.path()));
  const form = doc.getForm();
  expect(form.getTextField('LAST NAME_1').getText()).toMatch(/^SAMPLE-/);
  expect(form.getTextField('SOCIAL SECURITY NUMBER_1').getText() ?? '').toBe('');
  expect(form.getTextField('PRACTICE LOCATION ADDRESS Primary').getText()).toBeTruthy();
  await ctx.close();
});
