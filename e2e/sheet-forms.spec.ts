import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { setUp } from './setup';
import { inspectXlsx } from '../src/sheetform/xlsx';
import { makeRosterXlsx } from '../tests/sheetform/fixture';

const ORIGIN = 'http://localhost:4173';

test('Excel/CSV forms: synthetic payer workbook → map → save → filled xlsx and csv, all local', async ({ browser }) => {
  const offenders: string[] = [];
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto('/');
  await setUp(page, 'sheet forms pass');
  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Okafor/ })).toBeVisible();

  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  await page.getByRole('button', { name: 'Payer Spreadsheets', exact: true }).click();
  const scr = page.getByRole('region', { name: 'Excel and CSV form filler' });
  await scr.locator('input[type=file]').setInputFiles({ name: 'SAMPLE_Roster.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from(await makeRosterXlsx()) });
  await expect(scr.getByRole('status')).toContainText('Found 14 columns on sheet "Roster & Locations"');
  await expect(scr.getByLabel('Source for column G')).toHaveAttribute('data-value', 'provider.legal_last_name');
  await scr.getByRole('button', { name: 'Save Template' }).click();
  await expect(scr.getByRole('group', { name: 'Saved spreadsheet templates' }).getByRole('button', { name: 'SAMPLE Roster', exact: true })).toBeVisible();

  await scr.getByRole('button', { name: /^Groups/ }).click();
  const locs = scr.getByRole('group', { name: 'Groups / Facilities', exact: true });
  await locs.getByLabel(/North Austin/).check();
  await locs.getByLabel(/Houston/).check();
  await scr.getByRole('button', { name: /^Providers:/ }).click();
  await scr.getByLabel('Select all').check();
  const [dl] = await Promise.all([page.waitForEvent('download'), scr.getByRole('button', { name: 'Download filled Excel file' }).click()]);
  expect(dl.suggestedFilename()).toMatch(/^SAMPLE-Roster_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const r = await inspectXlsx(new Uint8Array(readFileSync(await dl.path())));
  if (!r.ok) throw new Error('bad xlsx');
  const head = r.sheets[1].head;
  // North Austin: Nguyen, Rivera; Houston: Nguyen, Okafor.
  expect([3, 4, 5, 6].map((i) => head[i][4])).toEqual(['Grace', 'Alicia', 'Grace', 'Daniel']);
  // The template has a formula in G6 (last name column): it is kept, and the screen says so.
  expect(head[5][6]).toBe('');
  await expect(scr.getByRole('status')).toContainText('Kept 1 formula cell from the template (G6)');
  expect(head[4][7]).toBe('04-12-1979');

  const csv = 'Last Name,First Name,DOB\r\n';
  await scr.locator('input[type=file]').setInputFiles({ name: 'SAMPLE_Roster2.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(scr.getByRole('status')).toContainText('Found 3 columns');
  await scr.getByRole('radio', { name: 'One row per provider', exact: true }).check();
  const [dl2] = await Promise.all([page.waitForEvent('download'), scr.getByRole('button', { name: 'Download filled CSV' }).click()]);
  expect(readFileSync(await dl2.path(), 'utf8')).toBe(`${csv}SAMPLE-Nguyen,Grace,02-18-1990\r\nSAMPLE-Okafor,Daniel,09-30-1984\r\nSAMPLE-Rivera,Alicia,04-12-1979\r\n`);
  expect(offenders).toEqual([]);
});
