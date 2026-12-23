import { expect, test } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';

test('phase 3 smoke: readiness pills, findings, pre-export gate, all local', async ({ browser }) => {
  const offenders: string[] = [];
  const ctx = await browser.newContext({ acceptDownloads: true, permissions: ['clipboard-read', 'clipboard-write'] });
  const page = await ctx.newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto('/');
  await page.getByLabel('New passcode').fill('phase three pass');
  await page.getByLabel('Confirm passcode').fill('phase three pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  const roster = page.getByRole('navigation', { name: 'Provider roster' });
  const okafor = roster.getByRole('button', { name: /SAMPLE-Okafor/ });
  const state = page.getByTestId('provider-state');
  await roster.getByRole('button', { name: /SAMPLE-Rivera/ }).click();
  await expect(state).toContainText('Ready');
  await okafor.click();
  await expect(state).toContainText('Blocked');
  await page.getByLabel('Facility/Group Name').selectOption('sample-loc-2');
  const matrix = page.getByRole('complementary', { name: 'Payer enrollment matrix' });
  const pill = matrix.getByRole('row', { name: /Medicare/ }).getByRole('button', { name: /Readiness BLOCKED/ });
  await expect(pill).toHaveCSS('color', 'rgb(164, 22, 26)'); // words, not a colored badge
  await pill.click();
  await expect(matrix.getByRole('list', { name: 'Medicare readiness issues' })).toContainText('Work history gap of 7 months');

  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  await page.getByRole('button', { name: 'Roster Export', exact: true }).click();
  const dlg = page.getByRole('region', { name: 'Roster export' });
  await dlg.getByRole('button', { name: /^Payers:/ }).click();
  await dlg.getByRole('button', { name: 'Clear payers' }).click();
  await dlg.getByRole('checkbox', { name: 'Superior (TX)' }).check();
  await dlg.getByRole('button', { name: 'Export CSV' }).click();
  const gate = dlg.getByRole('alertdialog', { name: 'Pre-export gate' });
  await expect(gate).toContainText('1 row is BLOCKED');
  const [download] = await Promise.all([page.waitForEvent('download'), gate.getByRole('button', { name: 'Export Anyway (Flagged)' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^roster-superior-/);
  await expect(dlg.getByRole('status')).toContainText('1 flagged BLOCKED');

  expect(offenders).toEqual([]);
  await ctx.close();
});
