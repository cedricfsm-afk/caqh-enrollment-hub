import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';
import { setUp } from './setup';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('logs a check with its proof and saves the log', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'verify pass one');
  await page.getByRole('region', { name: 'Get started' }).getByRole('button', { name: 'Load sample data' }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Rivera/ }).click();
  const card = page.getByRole('region', { name: 'Verification log' });
  await card.getByRole('button', { name: /^Log check for .*license/ }).first().click();
  const box = page.getByRole('dialog', { name: 'Log a check' });
  await box.getByLabel('Source').fill('SAMPLE Board');
  await box.getByLabel('Proof file').setInputFiles({ name: 'board.png', mimeType: 'image/png', buffer: PNG });
  await box.getByLabel('Note').fill('Active');
  await box.getByRole('button', { name: 'Save check' }).click();
  await expect(box).toBeHidden();
  await expect(card.getByText('Checked today')).toHaveCount(1);
  // The next check of the same item starts with the source used last.
  await card.getByRole('button', { name: /^Log check for .*license/ }).first().click();
  await expect(box.getByLabel('Source')).toHaveValue('SAMPLE Board');
  await box.getByRole('button', { name: 'Cancel' }).click();

  const [out] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Download log (PDF)' }).click()]);
  expect(out.suggestedFilename()).toMatch(/^verification-log-.*\.pdf$/);
  expect((await PDFDocument.load(readFileSync(await out.path()))).getPageCount()).toBe(1);
  await card.getByRole('button', { name: 'Show every check (1)' }).click();
  await card.getByRole('button', { name: /^Open proof for/ }).click();
  await expect(page.getByRole('dialog').getByRole('img')).toBeVisible();
  await page.keyboard.press('Escape');
  await card.getByRole('button', { name: /^Remove check of/ }).click();
  await expect(card.getByText('Checked today')).toHaveCount(0);
});

test('writes a letter from the record, and keeps an edited template', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'letters pass one');
  await page.getByRole('region', { name: 'Get started' }).getByRole('button', { name: 'Load sample data' }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Rivera/ }).click();
  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  await page.getByRole('button', { name: 'Letters & Emails', exact: true }).click();
  const letters = page.getByRole('region', { name: 'Letter writer' });
  await letters.getByRole('combobox', { name: 'Provider' }).selectOption('sample-prov-1');
  await letters.getByRole('combobox', { name: 'Group / Facility' }).selectOption('sample-loc-1');
  await letters.getByRole('combobox', { name: 'Payer' }).selectOption('aetna');
  const text = letters.getByRole('textbox', { name: 'Letter' });
  await expect(text).toHaveValue(/Aetna[\s\S]*SAMPLE-Rivera/);

  await letters.getByRole('button', { name: 'Edit template' }).click();
  const box = page.getByRole('dialog', { name: 'Edit template' });
  await box.getByLabel('Template text').fill('Hello {payer}, about {provider}.');
  await box.getByRole('button', { name: 'Save template' }).click();
  await expect(text).toHaveValue(/^Hello Aetna, about .*SAMPLE-Rivera/);
  await text.fill('My own words.');
  // Looking at another letter does not lose what was typed.
  await letters.getByRole('combobox', { name: 'Template' }).selectOption('denial');
  await expect(text).toHaveValue(/reconsider the denial/);
  await expect(letters.getByText(/Still to fill in: .*reason in the denial letter/)).toBeVisible();
  await letters.getByRole('combobox', { name: 'Template' }).selectOption('follow_up');
  await expect(text).toHaveValue('My own words.');
  await letters.getByRole('button', { name: 'Start over' }).click();
  await expect(text).toHaveValue(/^Hello Aetna/);

  // An email has its own subject, and warns when the enrollment does not match what it says.
  await letters.getByRole('combobox', { name: 'Template' }).selectOption('p_denied');
  await expect(letters.getByTestId('copy-subject')).toHaveText('Aetna did not approve your application');
  await expect(letters.getByRole('alert')).toBeVisible();
  await expect(letters.getByRole('button', { name: 'Copy message' })).toBeEnabled();
  await letters.getByRole('button', { name: 'Group / Facility only' }).click();
  await expect(letters.getByRole('combobox', { name: 'Template' })).toHaveValue('follow_up');
  await letters.getByRole('button', { name: 'Provider', exact: true }).click();
  await letters.getByRole('combobox', { name: 'Template' }).selectOption('follow_up');

  const [out] = await Promise.all([page.waitForEvent('download'), letters.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(out.suggestedFilename()).toMatch(/SAMPLE-Rivera.*Follow-Up.*Aetna.*\.pdf$/);
  expect((await PDFDocument.load(readFileSync(await out.path()))).getPageCount()).toBe(1);
});
