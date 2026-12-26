import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { setUp } from './setup';

const ORIGIN = 'http://localhost:4173';
const SHOTS = process.env.SHOTS_DIR;

test('username, recovery code, forgotten passcode, change passcode, backup with the code, start over', async ({ browser }) => {
  const offenders: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1, acceptDownloads: true });
  const page = await ctx.newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
  const data = async (item: string) => {
    await page.getByRole('button', { name: 'Data', exact: true }).click();
    await page.getByRole('group', { name: 'Data' }).getByRole('button', { name: item, exact: true }).click();
  };

  // Setup, step by step.
  await page.goto('/');
  await page.getByLabel('Username').fill('Maria');
  await page.getByLabel('New passcode').fill('first passcode');
  await page.getByLabel('Confirm passcode').fill('first passcode');
  await page.getByLabel('I agree to the terms and privacy page').check();
  await shot('1-setup');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled();
  const code = (await page.getByTestId('copy-recovery code').textContent())!;
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save as a file' }).click()]);
  const text = await readFile((await file.path())!, 'utf8');
  expect(text).toContain(code);
  expect(text).toContain('Username: Maria');
  await page.getByLabel('I saved my recovery code').check();
  await shot('2-recovery-code');
  // Printing shows the sheet and nothing else.
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.print-sheet')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Continue' })).toBeHidden();
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await page.getByRole('button', { name: /^Today/ }).click();
  await expect(page.getByText(/Hello, Maria/)).toBeVisible();
  await shot('3-today');
  await data('Export Encrypted Backup');
  const [backup] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export', exact: true }).click()]);
  const backupFile = { name: 'backup.enc.json', mimeType: 'application/json', buffer: await readFile((await backup.path())!) };

  // Forgotten passcode.
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Welcome back, Maria' })).toBeVisible();
  await shot('4-lock');
  await page.getByRole('button', { name: 'Forgot passcode?' }).click();
  await page.getByLabel('Recovery code').fill(code.toLowerCase());
  await page.getByLabel('New passcode').fill('second passcode');
  await page.getByLabel('Confirm passcode').fill('second passcode');
  await shot('5-forgot');
  await page.getByRole('button', { name: 'Set new passcode' }).click();
  await page.getByRole('button', { name: 'Provider Info', exact: true }).click();
  await expect(page.getByRole('button', { name: /SAMPLE-/ }).first()).toBeVisible(); // the data stayed

  // Change passcode in Settings.
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await shot('6-settings');
  await page.getByRole('button', { name: 'Change passcode' }).click();
  await page.getByLabel('Current passcode').fill('second passcode');
  await page.getByLabel('New passcode').fill('third passcode');
  await page.getByLabel('Confirm passcode').fill('third passcode');
  await shot('7-change-passcode');
  await page.getByRole('button', { name: 'Change passcode' }).click();
  await expect(page.getByText('Passcode changed.')).toBeVisible();

  // Start over, set up again, and restore the old backup with the old code.
  await page.reload();
  await page.getByRole('button', { name: 'Forgot passcode?' }).click();
  await page.getByText('Lost the code too? Start over').click();
  await page.getByLabel('Type DELETE to confirm').fill('DELETE');
  await shot('8-start-over');
  await page.getByRole('button', { name: 'Erase and start over' }).click();
  await setUp(page, 'after starting over');
  await data('Restore Backup');
  await page.getByLabel('Backup file').setInputFiles(backupFile);
  await page.getByRole('button', { name: 'Preview' }).click();
  await expect(page.getByRole('alert')).toContainText('or your recovery code');
  await page.getByLabel('Backup passphrase').fill(code);
  await page.getByRole('button', { name: 'Preview' }).click();
  await page.getByRole('dialog', { name: 'Restore preview' }).getByRole('button', { name: 'Replace All' }).click();
  await expect(page.getByText('Restored. All data was replaced with the backup.')).toBeVisible();
  expect(offenders).toEqual([]);
  await ctx.close();
});
