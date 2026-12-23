import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';

test('phase 6 smoke: backup banner, audit diff + revert, CSV, plain-JSON merge, clear all', async ({ browser }) => {
  const offenders: string[] = [];
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto('/');
  await page.getByLabel('New passcode').fill('phase six pass');
  await page.getByLabel('Confirm passcode').fill('phase six pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  const roster = page.getByRole('navigation', { name: 'Provider roster' });
  await expect(roster.getByRole('button', { name: /SAMPLE-/ })).toHaveCount(4); // 3 providers, Nguyen at 2 locations

  // Sample load is well over 15 audited edits → amber banner; Snooze hides it.
  const banner = page.getByRole('status', { name: 'Backup reminder' });
  await expect(banner).toContainText('edits since');
  await banner.getByRole('button', { name: 'Snooze 24h' }).click();
  await expect(banner).toHaveCount(0);

  // Edit a name, then revert it from the audit log.
  await roster.getByRole('button', { name: /SAMPLE-Okafor/ }).click();
  await expect(page.getByRole('region', { name: 'Provider details' }).getByRole('heading', { level: 2 })).toContainText('SAMPLE-Okafor');
  const last = page.getByRole('region', { name: 'Provider details' }).getByLabel('Last name', { exact: true });
  await expect(last).toHaveValue(/SAMPLE-Okafor/); // the form can lag the heading on slow runners
  const original = await last.inputValue();
  await last.fill('SAMPLE-Renamed');
  await last.blur();
  await expect(roster.getByRole('button', { name: /SAMPLE-Renamed/ })).toBeVisible();

  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Audit Log' }).click();
  const view = page.getByRole('region', { name: 'Audit log' });
  const row = view.getByRole('button', { name: /UPDATE.*SAMPLE-Renamed/ }).first();
  await row.click();
  await expect(view.locator('.diff-before', { hasText: original })).toBeVisible();
  await expect(view.locator('.diff-after', { hasText: 'SAMPLE-Renamed' })).toBeVisible();
  await view.getByRole('button', { name: 'Revert', exact: true }).click();
  await expect(view.getByRole('status')).toContainText('Reverted');
  await expect(view.getByRole('button', { name: /REVERT/ }).first()).toBeVisible();
  await expect(roster.getByRole('button', { name: /SAMPLE-Renamed/ })).toHaveCount(0);

  const [csv] = await Promise.all([page.waitForEvent('download'), view.getByRole('button', { name: 'Export Audit Log CSV' }).click()]);
  expect(csv.suggestedFilename()).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = readFileSync(await csv.path(), 'utf8');
  expect(text.split('\r\n')[0]).toContain('action_type');
  expect(text).toContain('REVERT');
  expect(text).not.toMatch(/900-?\d{2}-?\d{4}/);
  await page.getByRole('button', { name: 'Provider Info', exact: true }).click();

  // Plain JSON import → preview → Merge skips every existing ID.
  const plain = JSON.stringify({ providers: [], locations: [], assignments: [], enrollments: [], payers: [], audit_log: [] });
  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page.getByRole('button', { name: 'Restore Backup' }).click();
  await page.locator('input[type=file][accept*=json]').setInputFiles({ name: 'plain.json', mimeType: 'application/json', buffer: Buffer.from(plain) });
  await expect(page.getByText('Plain JSON backup (not encrypted)')).toBeVisible();
  await page.getByRole('button', { name: 'Preview' }).click();
  const pv = page.getByRole('dialog', { name: 'Restore preview' });
  await expect(pv.getByRole('row', { name: /^Providers 0 3/ })).toBeVisible();
  await pv.getByRole('button', { name: 'Merge / Skip Existing IDs' }).click();
  await expect(page.getByRole('dialog', { name: 'Restore backup' })).toContainText('Added 0 new rows');
  await page.getByRole('dialog', { name: 'Restore backup' }).getByRole('button', { name: 'Close' }).click();
  await expect(roster.getByRole('button', { name: /SAMPLE-/ })).toHaveCount(4); // 3 providers, Nguyen at 2 locations

  // Clear All Data → back to first run with nothing left.
  await page.getByRole('button', { name: 'Settings' }).click();
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await settings.getByLabel('Type DELETE to confirm').fill('DELETE');
  await settings.getByRole('button', { name: 'Clear All Data' }).click();
  await expect(page.getByLabel('New passcode')).toBeVisible();
  await page.getByLabel('New passcode').fill('phase six again');
  await page.getByLabel('Confirm passcode').fill('phase six again');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await expect(roster.getByRole('button', { name: /SAMPLE-/ })).toHaveCount(0);
  await expect(banner).toHaveCount(0);
  await ctx.close();
  expect(offenders).toEqual([]);
});
