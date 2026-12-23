import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';

test('phase 4 smoke: expirations KPIs, calendar, inline edit, CSV + PHI-free ics, all local', async ({ browser }) => {
  const offenders: string[] = [];
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto('/');
  await page.getByLabel('New passcode').fill('phase four pass');
  await page.getByLabel('Confirm passcode').fill('phase four pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Okafor/ })
    .getByTestId('readiness-pill')).toHaveText('BLOCKED');

  await page.getByRole('button', { name: 'Expirations' }).click();
  const dash = page.getByRole('region', { name: 'Expirations dashboard' });
  const kpis = dash.getByRole('group', { name: 'Expiration windows' });
  await expect(kpis.getByRole('button', { name: /Expired/ })).toContainText('1');
  await expect(dash.getByRole('region', { name: 'Monthly calendar' }).getByRole('button', { name: /: \d+ due$/ }).first()).toBeVisible();

  await kpis.getByRole('button', { name: /0–30d/ }).click();
  const queue = dash.getByRole('table', { name: 'Action queue' });
  await expect(queue.getByRole('row')).toHaveCount(3); // header + Okafor license + malpractice

  await kpis.getByRole('button', { name: /Expired/ }).click();
  const today = new Date();
  const us = `${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}-${today.getFullYear()}`;
  await queue.getByLabel(/Okafor.* CAQH Attestation last attested/).fill(us); // MM-DD-YYYY box, saved on Enter
  await queue.getByLabel(/Okafor.* CAQH Attestation last attested/).press('Enter');
  await expect(dash.getByText('Nothing matches these filters.')).toBeVisible(); // no longer expired
  await dash.getByRole('button', { name: 'Reset filters' }).click();
  await expect(queue.getByLabel(/Okafor.* CAQH Attestation renewal status/)).toHaveValue('Updated');

  // Missing Docs: no dates, so they are listed but never reach the calendar file.
  await kpis.getByRole('button', { name: /Missing Docs/ }).click();
  await expect(queue).toContainText('Not on file');
  await expect(dash.getByRole('button', { name: 'Export .ics (no PHI)' })).toBeDisabled();
  await queue.getByRole('button', { name: /^Mark EFT \/ Voided Check on file/ }).click();
  await expect(dash.getByRole('status')).toContainText('Marked EFT / Voided Check on file');
  await dash.getByRole('button', { name: 'Reset filters' }).click();

  const [csv] = await Promise.all([page.waitForEvent('download'), dash.getByRole('button', { name: 'Export Renewal CSV' }).click()]);
  expect(csv.suggestedFilename()).toMatch(/^renewals-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(readFileSync(await csv.path(), 'utf8')).toContain('Renewal_Status');
  const [ics] = await Promise.all([page.waitForEvent('download'), dash.getByRole('button', { name: 'Export .ics (no PHI)' }).click()]);
  const icsText = readFileSync(await ics.path(), 'utf8');
  expect(icsText).toContain('BEGIN:VCALENDAR');
  expect(icsText).not.toMatch(/SAMPLE|Okafor|Rivera|Nguyen|S900/);

  await page.getByRole('button', { name: 'Provider Info' }).click();
  const okafor = page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Okafor/ });
  await expect(okafor).toBeVisible();

  expect(offenders).toEqual([]);
  await ctx.close();
});
