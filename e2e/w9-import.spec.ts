import { expect, test } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { GROUP, makeW9 } from '../tests/imports/w9/make';
import { setUp } from './setup';

const SHOTS = process.env.SHOTS;

test('W-9 PDFs: read, check, save, undo', async ({ page }) => {
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
  await page.goto('/');
  await setUp(page, 'w9 passcode');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('button', { name: /SAMPLE-Okafor/ })).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /Groups and Facilities/ }).click();
  const imp = page.getByRole('dialog', { name: 'Import groups and facilities' });
  await expect(imp.getByRole('button', { name: 'Choose W-9 PDFs' })).toBeVisible();
  await shot('1-choose-w9');
  const pdf = async (name: string, ...a: Parameters<typeof makeW9>) => ({ name, mimeType: 'application/pdf', buffer: Buffer.from(await makeW9(...a)) });
  const other = { text: { 1: 'SAMPLE Mountain Health LLC', 3: 'P', 7: '55 Lake Ave', 8: 'Boulder, CO 80301', 14: '98', 15: '7654321' }, tick: 5 };
  await imp.getByLabel('W-9 files').setInputFiles([
    await pdf('known-group.pdf', 2024, GROUP), await pdf('new-group.pdf', 2018, other, true),
  ]);
  const known = imp.getByRole('group', { name: 'known-group.pdf' }), fresh = imp.getByRole('group', { name: 'new-group.pdf' });
  await expect(known.getByLabel('Tax ID/EIN')).toHaveValue('991234567');
  await expect(known.getByLabel('Save to')).not.toHaveValue('new');
  await expect(fresh.getByLabel('Tax classification')).toHaveValue('LLC taxed as partnership');
  await expect(fresh.getByLabel('Save to')).toHaveValue('new');
  await shot('2-check');
  await fresh.getByLabel('The address is').selectOption('service');
  await imp.getByRole('button', { name: 'Add 1 location, update 1' }).click();
  await shot('3-done');
  await imp.getByRole('button', { name: 'Open the first one' }).click();
  await page.getByLabel('Facility/Group Name').selectOption({ label: 'SAMPLE Mountain Health LLC' });
  await expect(page.getByTestId('facility-service_city')).toContainText('Boulder');
  await expect(page.getByTestId('facility-tax_classification')).toContainText('LLC taxed as partnership');
  await shot('4-facility-info');

  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Audit Log' }).click();
  await page.getByRole('button', { name: /BULK_LOCATION_IMPORT/ }).click();
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Undo whole import' }).click();
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Facility Info' }).click();
  await expect(page.getByLabel('Facility/Group Name').locator('option')).toHaveCount(2);
});

test('W-9 import says why a scan cannot be read', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'w9 passcode');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /Groups and Facilities/ }).click();
  await page.getByLabel('W-9 files').setInputFiles(fileURLToPath(new URL('../tests/fixtures/caqh_scanned.pdf', import.meta.url)));
  await expect(page.getByRole('alert')).toContainText('is a picture (a scan)');
});
