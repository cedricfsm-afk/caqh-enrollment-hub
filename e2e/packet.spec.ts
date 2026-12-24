import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { setUp } from './setup';

const CV = fileURLToPath(new URL('../tests/fixtures/caqh_sample_a.pdf', import.meta.url));
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('puts a filled form and the attached documents into one PDF', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'packet pass one');
  await page.getByRole('region', { name: 'Get started' }).getByRole('button', { name: 'Load sample data' }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Okafor/ }).click();
  await page.getByRole('region', { name: 'Provider documents' }).getByTestId('file-CV').setInputFiles(CV);
  await expect(page.getByRole('button', { name: 'Open CV file caqh_sample_a.pdf' })).toBeVisible();
  const cvPages = (await PDFDocument.load(readFileSync(CV))).getPageCount();

  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  const pdf = page.getByRole('region', { name: 'PDF form filler' });
  const [blank] = await Promise.all([page.waitForEvent('download'), pdf.getByRole('button', { name: 'Download Sample Test PDF' }).click()]);
  await pdf.locator('input[type=file]').setInputFiles({ name: 'SAMPLE_Form.pdf', mimeType: 'application/pdf', buffer: readFileSync(await blank.path()) });
  await pdf.getByRole('button', { name: 'Save Template' }).click();
  await expect(pdf.getByText(/^Saved template "/)).toBeVisible(); // not the "Saved templates:" heading, which is there too

  await page.getByRole('button', { name: 'Packet', exact: true }).click();
  const packet = page.getByRole('region', { name: 'Packet builder' });
  await packet.getByRole('combobox', { name: 'Provider' }).selectOption('sample-prov-2');
  await packet.getByRole('combobox', { name: 'Group / Facility' }).selectOption('sample-loc-1');
  await packet.getByRole('combobox', { name: 'Payer' }).selectOption('wellmed');
  await packet.getByRole('button', { name: /^Forms to fill/ }).click();
  await packet.getByRole('checkbox', { name: 'SAMPLE Form' }).check();
  await page.keyboard.press('Escape');
  // A needed paper with no file can be attached right here, and is ticked once it is.
  await expect(packet.getByRole('checkbox', { name: 'Include W-9' })).toBeDisabled();
  await packet.getByTestId('file-W-9').setInputFiles({ name: 'w9.png', mimeType: 'image/png', buffer: PNG });
  await expect(packet.getByRole('checkbox', { name: 'Include W-9, w9.png' })).toBeChecked();
  await packet.getByRole('checkbox', { name: /Include CV/ }).check();
  await packet.getByRole('button', { name: 'Move SAMPLE Form down' }).click();
  await expect(packet.getByRole('row').nth(2)).toContainText('SAMPLE Form');

  const [out] = await Promise.all([page.waitForEvent('download'), packet.getByRole('button', { name: 'Make packet' }).click()]);
  expect(out.suggestedFilename()).toMatch(/Okafor.*_Packet_\d{2}-\d{2}-\d{4}\.pdf$/);
  const made = await PDFDocument.load(readFileSync(await out.path()));
  const formPages = (await PDFDocument.load(readFileSync(await blank.path()))).getPageCount();
  expect(made.getPageCount()).toBe(1 + formPages + 1 + cvPages);
  expect(made.getForm().getFields()).toHaveLength(0);
  await expect(packet.getByRole('status')).toContainText('Saved ');
});
