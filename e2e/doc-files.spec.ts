import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { setUp } from './setup';

const PDF = fileURLToPath(new URL('../tests/fixtures/caqh_sample_a.pdf', import.meta.url));

test('attach a file, see it, back it up, restore it on another computer, remove and undo', async ({ browser }) => {
  const page = await (await browser.newContext({ acceptDownloads: true })).newPage();
  await page.goto('/');
  await setUp(page, 'files pass one');
  await page.getByRole('region', { name: 'Get started' }).getByRole('button', { name: 'Load sample data' }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Okafor/ }).click();

  const docs = page.getByRole('region', { name: 'Provider documents' });
  await docs.getByTestId('file-CV').setInputFiles(PDF);
  const link = docs.getByRole('button', { name: 'Open CV file caqh_sample_a.pdf' });
  await link.click();
  const view = page.getByRole('dialog', { name: 'File: caqh_sample_a.pdf' });
  await expect(view.getByRole('img', { name: /page 1 of/ })).toBeVisible();
  const [saved] = await Promise.all([page.waitForEvent('download'), view.getByRole('button', { name: 'Download' }).click()]);
  expect(readFileSync(await saved.path()).equals(readFileSync(PDF))).toBe(true);
  await page.keyboard.press('Escape');
  await expect(link).toBeFocused();

  // A group's papers can be added while its form is open.
  await page.getByRole('button', { name: 'Edit location' }).click();
  const form = page.getByRole('dialog', { name: 'Edit location' });
  await form.getByTestId('file-W-9').setInputFiles({ name: 'w9.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') });
  await form.getByRole('button', { name: 'Open W-9 file w9.png' }).click();
  await expect(page.getByRole('dialog', { name: 'File: w9.png' }).getByRole('img', { name: 'w9.png' })).toBeVisible();
  await page.getByRole('dialog', { name: 'File: w9.png' }).getByRole('button', { name: 'Close' }).click();
  await form.getByRole('button', { name: 'Save location' }).click();
  // Only when group fields changed does it offer to copy them on.
  await expect(form).toHaveCount(0);

  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('group', { name: 'Data' }).getByRole('button', { name: 'Export Encrypted Backup' }).click();
  await expect(page.getByText(/Includes 2 attached files/)).toBeVisible();
  const [backup] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()]);
  const path = await backup.path();

  const other = await (await browser.newContext()).newPage();
  await other.goto('/');
  await setUp(other, 'another pass');
  await other.getByRole('button', { name: 'Data', exact: true }).click();
  await other.getByRole('button', { name: 'Restore Backup' }).click();
  await other.getByLabel('Backup file').setInputFiles({ name: 'b.enc.json', mimeType: 'application/json', buffer: readFileSync(path) });
  await other.getByLabel(/Try my app passcode/).uncheck();
  await other.getByLabel('Backup passphrase').fill('files pass one');
  await other.getByRole('button', { name: 'Preview' }).click();
  await expect(other.getByRole('row', { name: /Attached files 2 0 0 2/ })).toBeVisible();
  await other.getByRole('button', { name: 'Replace All' }).click();
  await expect(other.getByRole('status')).toHaveText('Restored. All data was replaced with the backup.');
  await other.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await other.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Okafor/ }).click();
  await other.getByRole('button', { name: 'Open CV file caqh_sample_a.pdf' }).click();
  const there = other.getByRole('dialog', { name: 'File: caqh_sample_a.pdf' });
  await expect(there.getByRole('img', { name: /page 1 of/ })).toBeVisible();

  await there.getByRole('button', { name: 'Remove file' }).click();
  await other.getByRole('alertdialog', { name: 'Confirm remove' }).getByRole('button', { name: 'Remove' }).click();
  await expect(other.getByRole('button', { name: 'Open CV file caqh_sample_a.pdf' })).toHaveCount(0);
  await other.getByRole('button', { name: 'Data', exact: true }).click();
  await other.getByRole('button', { name: 'Audit Log' }).click();
  await other.getByRole('button', { name: /DELETE.*File: CV, SAMPLE-Okafor/ }).click();
  await other.getByRole('button', { name: 'Revert', exact: true }).click();
  await other.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Provider Info' }).click();
  await expect(other.getByRole('button', { name: 'Open CV file caqh_sample_a.pdf' })).toBeVisible();
});
