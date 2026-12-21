import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';

test('phase 2 smoke: roster preview, CSV export and TSV copy, all local', async ({ browser }) => {
  const offenders: string[] = [];
  const ctx = await browser.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto('/');
  await page.getByLabel('New passcode').fill('phase two pass');
  await page.getByLabel('Confirm passcode').fill('phase two pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-/ })).toHaveCount(3);

  await page.getByRole('button', { name: 'Roster Export' }).click();
  const dlg = page.getByRole('dialog', { name: 'Roster export' });
  await dlg.getByRole('checkbox', { name: 'No enrollment' }).uncheck();
  await dlg.getByLabel('Preset').selectOption('tx_medicaid');
  const table = dlg.getByRole('table', { name: 'Roster preview' });
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table.locator('td.blank-required').first()).toHaveCSS('background-color', 'rgb(255, 243, 163)');

  // Phase 3: one TX Medicaid row is BLOCKED, so the pre-export gate asks first.
  await dlg.getByRole('button', { name: 'Export CSV' }).click();
  const anyway = dlg.getByRole('button', { name: 'Export Anyway (Flagged)' });
  const [download] = await Promise.all([page.waitForEvent('download'), anyway.click()]);
  expect(download.suggestedFilename()).toMatch(/^roster-tx-medicaid-\d{4}-\d{2}-\d{2}\.csv$/);
  const csv = readFileSync(await download.path(), 'utf8');
  expect(csv.split('\r\n')[0]).toMatch(/^Action_Type,Effective_Date,Payer_MCO_Name,/);
  expect(csv).toContain('***-**-2222');
  expect(csv).not.toMatch(/900-?11-?2222/);

  await dlg.getByRole('button', { name: 'Copy for Sheets (TSV)' }).click();
  await anyway.click();
  await expect(dlg.getByRole('status')).toContainText('Copied 2 rows');
  const tsv = await page.evaluate(() => navigator.clipboard.readText());
  expect(tsv.split('\n')).toHaveLength(3);
  expect(tsv.split('\n')[0].split('\t')).toHaveLength(55);

  // Location / provider picker: untick Houston, only the North Austin row is left.
  await dlg.getByRole('checkbox', { name: 'SAMPLE Gulf Coast – Houston Medical Center' }).uncheck();
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table).not.toContainText('SAMPLE-Okafor');
  // "No enrollment" adds Nguyen, assigned to North Austin with no TX Medicaid enrollment.
  await dlg.getByRole('checkbox', { name: 'No enrollment' }).check();
  await expect(table.getByRole('row')).toHaveCount(3);
  await expect(table).toContainText('SAMPLE-Nguyen, Grace · SAMPLE Lone Star – North Austin · No enrollment');

  expect(offenders).toEqual([]);
  await ctx.close();
});
