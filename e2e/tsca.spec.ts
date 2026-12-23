import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { setUp } from './setup';
import { PDFDocument } from 'pdf-lib';
import { readFileSync } from 'node:fs';

// The blank Texas Standardized Credentialing Application (public form, no personal data).
const TSCA = fileURLToPath(new URL('../tests/fixtures/tsca_blank.pdf', import.meta.url));

test('TSCA: recognized, mapped from CAQH data, SSN left unmapped, fills', async ({ browser }) => {
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  await page.goto('/');
  await setUp(page, 'tsca test pass');
  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  const scr = page.getByRole('region', { name: 'PDF form filler' });
  await scr.locator('input[type=file]').setInputFiles(TSCA);
  await expect(scr.getByRole('status')).toContainText('fillable fields');
  await expect(scr.getByRole('status')).toContainText('Texas Standardized Credentialing Application');
  await expect(scr.getByLabel('Source for LAST NAME_1')).toHaveAttribute('data-value', 'provider.legal_last_name');
  await expect(scr.getByLabel('Source for SOCIAL SECURITY NUMBER_1')).toHaveAttribute('data-value', '');
  await expect(scr.getByRole('note', { name: 'Auto-suggested matches' })).toContainText('matched automatically');
  await expect(scr.getByText('FULL SSN')).toHaveCount(0);

  await scr.getByLabel('Group / Facility').selectOption({ label: 'SAMPLE Lone Star – North Austin (SAMPLE Lone Star Family Clinic PLLC)' });
  await scr.getByRole('button', { name: /^Providers:/ }).click();
  await scr.getByRole('group', { name: 'Providers', exact: true }).getByRole('checkbox').nth(1).check();
  await page.keyboard.press('Escape');
  // The pickers and the button stay in view all the way down this 1,100-field form.
  await scr.getByRole('table', { name: 'Field mapper' }).getByRole('combobox').last().scrollIntoViewIfNeeded();
  await expect(scr.getByLabel('Group / Facility')).toBeInViewport({ ratio: 1 });
  await expect(scr.getByRole('button', { name: 'Generate PDF' })).toBeInViewport({ ratio: 1 });
  const [dl] = await Promise.all([page.waitForEvent('download'), scr.getByRole('button', { name: 'Generate PDF' }).click()]);
  const doc = await PDFDocument.load(readFileSync(await dl.path()));
  const form = doc.getForm();
  expect(form.getTextField('LAST NAME_1').getText()).toMatch(/^SAMPLE-/);
  expect(form.getTextField('SOCIAL SECURITY NUMBER_1').getText() ?? '').toBe('');
  expect(form.getTextField('PRACTICE LOCATION ADDRESS Primary').getText()).toBeTruthy();
  await ctx.close();
});
