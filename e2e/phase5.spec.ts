import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { setUp } from './setup';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';

const ORIGIN = 'http://localhost:4173';

test('phase 5 smoke: sample form → map → save → batch zip + flattened single, all local', async ({ browser }) => {
  const offenders: string[] = [];
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto('/');
  await setUp(page, 'phase five pass');
  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Okafor/ })).toBeVisible();

  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  const scr = page.getByRole('region', { name: 'PDF form filler' });
  const [sample] = await Promise.all([page.waitForEvent('download'), scr.getByRole('button', { name: 'Download Sample Test PDF' }).click()]);
  expect(sample.suggestedFilename()).toBe('SAMPLE_Test_Enrollment_Form.pdf');
  await scr.locator('input[type=file]').setInputFiles(await sample.path());
  await expect(scr.getByRole('status')).toContainText('Found 23 fillable fields');

  await expect(scr.getByLabel('Source for Individual NPI')).toHaveAttribute('data-value', 'provider.individual_npi');
  await scr.getByLabel('Source for SSN').click();
  await page.keyboard.type('ssn unmasked');
  await scr.getByRole('option', { name: /SSN \(FULL/ }).click();
  await scr.getByLabel('Template name').fill('Test Form');
  await scr.getByRole('button', { name: 'Save Template' }).click();
  await expect(scr.getByRole('group', { name: 'Saved templates' }).getByRole('button', { name: 'Test Form', exact: true })).toBeVisible();

  // Reopened: a box blanked by hand stays blank, and the automatic matches still say so until checked.
  const template = scr.getByRole('group', { name: 'Saved templates' }).getByRole('button', { name: 'Test Form', exact: true });
  const box = scr.getByRole('combobox', { name: 'Source for City' });
  await expect(box).toHaveAttribute('data-value', 'location.service_city');
  await box.fill('');
  await box.press('Enter');
  await scr.getByRole('button', { name: 'Save Template' }).click();
  await expect(scr.getByRole('status')).toContainText('Saved template');
  await template.click();
  await expect(scr.getByRole('status')).toHaveText('Opened "Test Form".');
  await expect(box).toHaveAttribute('data-value', '');
  await expect(scr.getByText('Auto', { exact: true }).first()).toBeVisible();
  await scr.getByRole('button', { name: 'Mark all as checked' }).click();
  await expect(scr.getByText('Auto', { exact: true })).toHaveCount(0);

  await scr.getByLabel('Group / Facility').selectOption({ label: 'SAMPLE Lone Star – North Austin (SAMPLE Lone Star Family Clinic PLLC)' });
  await scr.getByRole('button', { name: /^Providers:/ }).click();
  await scr.getByLabel('Select all').check();
  const [zipDl] = await Promise.all([page.waitForEvent('download'), scr.getByRole('button', { name: 'Generate 3 PDFs (.zip)' }).click()]);
  expect(zipDl.suggestedFilename()).toMatch(/^Batch_3_Test-Form_\d{2}-\d{2}-\d{4}\.zip$/);
  const zip = await JSZip.loadAsync(readFileSync(await zipDl.path()));
  const names = Object.keys(zip.files).sort();
  expect(names).toHaveLength(3);
  expect(names[0]).toMatch(/^SAMPLE-Nguyen_Grace_Test-Form_\d{2}-\d{2}-\d{4}\.pdf$/);
  const rivera = names.find((n) => n.startsWith('SAMPLE-Rivera'))!;
  const form = (await PDFDocument.load(await zip.file(rivera)!.async('uint8array'))).getForm();
  expect(form.getTextField('SSN').getText()).toBe('900112222');
  expect(form.getTextField('Provider Last Name').getText()).toBe('SAMPLE-Rivera');

  // Reopen the saved template after a reload: bytes + mapping persist in IndexedDB.
  await page.reload();
  await page.getByLabel('Passcode').fill('phase five pass');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  await scr.getByRole('group', { name: 'Saved templates' }).getByRole('button', { name: 'Test Form', exact: true }).click();
  await expect(scr.getByLabel('Source for SSN')).toHaveAttribute('data-value', 'provider.ssn_full');
  await scr.getByRole('radio', { name: 'Flatten PDF' }).check();
  await scr.getByRole('button', { name: /^Providers:/ }).click();
  await scr.getByRole('group', { name: 'Providers', exact: true }).getByLabel(/SAMPLE-Okafor/).check();
  const [one] = await Promise.all([page.waitForEvent('download'), scr.getByRole('button', { name: 'Generate PDF' }).click()]);
  expect(one.suggestedFilename()).toMatch(/^SAMPLE-Okafor_Daniel_Test-Form_\d{2}-\d{2}-\d{4}\.pdf$/);
  expect((await PDFDocument.load(readFileSync(await one.path()))).getForm().getFields()).toHaveLength(0);

  expect(offenders).toEqual([]);
  await ctx.close();
});
