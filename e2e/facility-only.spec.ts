import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { setUp } from './setup';

test('fills a PDF and a spreadsheet for facilities, with no provider picked', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'facility only pass');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();

  const pdf = page.getByRole('region', { name: 'PDF form filler' });
  const [sample] = await Promise.all([page.waitForEvent('download'), pdf.getByRole('button', { name: 'Download Sample Test PDF' }).click()]);
  await pdf.getByRole('button', { name: 'Group / Facility only' }).click();
  await pdf.locator('input[type=file]').setInputFiles({ name: 'SAMPLE_Test_Enrollment_Form.pdf', mimeType: 'application/pdf', buffer: readFileSync(await sample.path()) });
  await expect(pdf.getByLabel('Source for Group NPI')).toHaveAttribute('data-value', 'location.group_npi');
  await expect(pdf.getByRole('button', { name: /^Providers:/ })).toHaveCount(0);
  await pdf.getByRole('button', { name: 'Groups / Facilities: None' }).click();
  await pdf.getByRole('checkbox', { name: /North Austin/ }).check();
  await page.keyboard.press('Escape');
  const [one] = await Promise.all([page.waitForEvent('download'), pdf.getByRole('button', { name: 'Generate PDF' }).click()]);
  expect(one.suggestedFilename()).toMatch(/^SAMPLE-Lone-Star-North-Austin_SAMPLE-Test-Enrollment-Form_\d{2}-\d{2}-\d{4}\.pdf$/);
  const form = (await PDFDocument.load(readFileSync(await one.path()))).getForm();
  expect(form.getTextField('Group Name').getText()).toBe('SAMPLE Lone Star Family Clinic PLLC');
  expect(form.getTextField('Provider Last Name').getText() ?? '').toBe('');

  // The facility picked for the PDF is still picked for the spreadsheet.
  await page.getByRole('button', { name: 'Payer Spreadsheets' }).click();
  const sheet = page.getByRole('region', { name: 'Excel and CSV form filler' });
  await sheet.getByRole('button', { name: 'Group / Facility only' }).click();
  await sheet.locator('input[type=file]').setInputFiles({ name: 'groups.csv', mimeType: 'text/csv', buffer: Buffer.from('Facility Name,NPI,City\n') });
  await expect(sheet.getByText('One row per group or facility.')).toBeVisible();
  const [csv] = await Promise.all([page.waitForEvent('download'), sheet.getByRole('button', { name: 'Download filled CSV' }).click()]);
  expect(readFileSync(await csv.path(), 'utf8')).toMatch(/^Facility Name,NPI,City\r?\nSAMPLE Lone Star Family Clinic PLLC,\d{10},Austin/);
});
