import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import JSZip from 'jszip';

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
  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-/ })).toHaveCount(4); // 3 providers, Nguyen at 2 locations

  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  await page.getByRole('button', { name: 'Roster Export', exact: true }).click();
  const dlg = page.getByRole('region', { name: 'Roster export' });
  await dlg.getByRole('button', { name: /^Statuses:/ }).click();
  await dlg.getByRole('checkbox', { name: 'No enrollment' }).uncheck();
  await dlg.getByRole('button', { name: /^Payers:/ }).click();
  await dlg.getByRole('button', { name: 'Clear payers' }).click();
  await dlg.getByRole('checkbox', { name: 'TMHP (TX)' }).check();
  await dlg.getByRole('checkbox', { name: 'Superior (TX)' }).check();
  // One table and one file per payer.
  await expect(dlg.getByRole('table', { name: /^Roster preview: / })).toHaveCount(2);
  const superior = dlg.getByRole('table', { name: 'Roster preview: Superior (TX)' });
  await expect(superior.locator('td.blank-required').first()).toHaveCSS('background-color', 'rgb(255, 248, 207)');

  // Phase 3: the Superior row is BLOCKED, so the pre-export gate asks first.
  await dlg.getByRole('button', { name: 'Export 2 CSVs (zip)' }).click();
  const anyway = dlg.getByRole('button', { name: 'Export Anyway (Flagged)' });
  const [download] = await Promise.all([page.waitForEvent('download'), anyway.click()]);
  expect(download.suggestedFilename()).toMatch(/^roster-payers-\d{4}-\d{2}-\d{2}\.zip$/);
  const zip = await JSZip.loadAsync(readFileSync(await download.path()));
  const names = Object.keys(zip.files).sort();
  expect(names).toHaveLength(2);
  expect(names[0]).toMatch(/^roster-superior-/);
  expect(names[1]).toMatch(/^roster-tmhp-/);
  const csv = await zip.file(names[1])!.async('string');
  expect(csv.split('\r\n')[0]).toMatch(/^Action_Type,Effective_Date,Payer_MCO_Name,/);
  expect(csv).toContain('***-**-2222');
  expect(csv).not.toMatch(/900-?11-?2222/);

  await dlg.getByRole('region', { name: 'TMHP (TX) roster' }).getByRole('button', { name: 'Copy this payer (TSV)' }).click();
  await expect(dlg.getByRole('status')).toContainText('Copied 1 rows');
  const tsv = await page.evaluate(() => navigator.clipboard.readText());
  expect(tsv.split('\n')).toHaveLength(2);
  expect(tsv.split('\n')[0].split('\t')).toHaveLength(55);

  // Location / provider picker: untick Houston, only the North Austin (TMHP) row is left.
  await dlg.getByRole('button', { name: /^Locations and providers:/ }).click();
  await dlg.getByRole('checkbox', { name: 'SAMPLE Gulf Coast – Houston Medical Center' }).uncheck();
  const table = dlg.getByRole('table', { name: 'Roster preview' });
  await expect(table.getByRole('row')).toHaveCount(2);
  await expect(table).not.toContainText('SAMPLE-Okafor');
  // "No enrollment" adds Nguyen, assigned to North Austin with no enrollment at these payers.
  await dlg.getByRole('button', { name: /^Statuses:/ }).click();
  await dlg.getByRole('checkbox', { name: 'No enrollment' }).check();
  await expect(dlg.getByRole('table', { name: 'Roster preview: TMHP (TX)' })).toContainText('SAMPLE-Nguyen, Grace · SAMPLE Lone Star – North Austin · No enrollment');

  expect(offenders).toEqual([]);
  await ctx.close();
});
