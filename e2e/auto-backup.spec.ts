import { expect, test } from '@playwright/test';
import { setUp } from './setup';

const ORIGIN = 'http://localhost:4173';
const SHOTS = process.env.SHOTS_DIR;

test('automatic backups: pick a folder, save, survive a reload, restore the saved file', async ({ browser }) => {
  const offenders: string[] = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await ctx.newPage();
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  // A real browser folder (private to the site) stands in for the one the user would pick: Chrome's own window can't be driven.
  await page.addInitScript(() => {
    Object.assign(window, {
      showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('ProviderKeep Backups', { create: true }),
    });
  });
  const saved = () => page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('ProviderKeep Backups', { create: true });
    const out: Array<{ name: string; text: string }> = [];
    for await (const [name, h] of (dir as unknown as { entries(): AsyncIterable<[string, FileSystemFileHandle]> }).entries()) out.push({ name, text: await (await h.getFile()).text() });
    return out.sort((a, b) => a.name.localeCompare(b.name));
  });
  const menu = async (item: string) => {
    await page.getByRole('button', { name: 'Data', exact: true }).click();
    await page.getByRole('button', { name: item, exact: true }).click();
  };

  await page.goto('/');
  await setUp(page, 'auto backup pass');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('status', { name: 'Backup reminder' })).toBeVisible();

  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await shot('1-data-menu');
  await page.getByRole('button', { name: 'Automatic Backups' }).click();
  const dialog = page.getByRole('dialog', { name: 'Automatic backups' });
  await expect(dialog.getByRole('button', { name: 'Choose folder' })).toBeVisible();
  await shot('2-choose-folder');
  await dialog.getByRole('button', { name: 'Choose folder' }).click();
  await expect(dialog.getByText('Backup saved.')).toBeVisible();
  await expect(dialog.getByText('ProviderKeep Backups', { exact: true })).toBeVisible();
  await shot('3-on');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('status', { name: 'Backup reminder' })).toHaveCount(0); // a good save resets the reminder

  const first = await saved();
  expect(first).toHaveLength(1);
  expect(first[0].name).toMatch(/^providerkeep-auto-backup-\d{4}-\d{2}-\d{2}-\d{4}\.enc\.json$/);
  expect(first[0].text).not.toContain('SAMPLE');

  // 13 hours later, after a reload: due at Unlock, but nothing changed.
  await page.clock.install({ time: new Date(Date.now() + 13 * 3_600_000) });
  await page.reload();
  await page.getByLabel('Passcode').fill('auto backup pass');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await menu('Automatic Backups');
  await expect(dialog.getByText('ProviderKeep Backups', { exact: true })).toBeVisible();
  expect(await saved()).toHaveLength(1); // nothing changed, so nothing new
  await dialog.getByRole('button', { name: 'Back Up Now' }).click();
  await expect(dialog.getByText('Backup saved.')).toBeVisible();
  expect(await saved()).toHaveLength(2);

  // Folder gone: the banner says so.
  await page.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry('ProviderKeep Backups', { recursive: true }));
  await dialog.getByRole('button', { name: 'Back Up Now' }).click();
  await expect(dialog.getByRole('alert')).toContainText('was not found');
  await dialog.getByRole('button', { name: 'Close' }).click();
  const banner = page.getByRole('status', { name: 'Automatic backup problem' });
  await expect(banner).toContainText('did not save');
  await shot('4-problem');
  await banner.getByRole('button', { name: 'Choose folder' }).click();
  await expect(banner).toHaveCount(0);

  // The saved file restores.
  await menu('Restore Backup');
  await page.getByLabel('Backup file').setInputFiles({ name: first[0].name, mimeType: 'application/json', buffer: Buffer.from(first[0].text) });
  await page.getByRole('button', { name: 'Preview' }).click();
  await page.getByRole('dialog', { name: 'Restore preview' }).getByRole('button', { name: 'Replace All' }).click();
  await expect(page.getByText('Restored. All data was replaced with the backup.')).toBeVisible();
  expect(offenders).toEqual([]);
  await ctx.close();
});

test('after 4 hours without use: backs up, asks, and locks', async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOTS ? 2 : 1 });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    Object.assign(window, {
      showDirectoryPicker: async () => (await navigator.storage.getDirectory()).getDirectoryHandle('ProviderKeep Backups', { create: true }),
    });
  });
  const count = () => page.evaluate(async () => {
    const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('ProviderKeep Backups', { create: true });
    let n = 0;
    for await (const _ of (dir as unknown as { keys(): AsyncIterable<string> }).keys()) n++;
    return n;
  });
  await page.clock.install();
  await page.goto('/');
  await setUp(page, 'idle lock pass');
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Automatic Backups' }).click();
  const dialog = page.getByRole('dialog', { name: 'Automatic backups' });
  await dialog.getByRole('button', { name: 'Choose folder' }).click();
  await expect(dialog.getByText('Backup saved.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByText('SAMPLE').first()).toBeVisible();
  await page.getByRole('button', { name: 'Logins', exact: true }).click();
  await expect(page.getByText('dokafor@example.invalid')).toBeVisible(); // the last sample record is in
  expect(await count()).toBe(1);

  const ask = page.getByRole('dialog', { name: 'Ready to lock?' });
  await page.clock.fastForward('03:50:00');
  await expect(ask).toHaveCount(0);
  await page.clock.fastForward('00:10:30');
  await expect(ask).toContainText('Your backup is saved.');
  expect(await count()).toBe(2);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/5-ready-to-lock.png` });
  await ask.getByRole('button', { name: 'Keep working' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByTestId('workspace')).toBeVisible();

  await page.clock.fastForward('04:00:30');
  await expect(ask).toContainText('Your backup is already up to date.');
  await ask.getByRole('button', { name: 'Lock now' }).click();
  await expect(page.getByLabel('Passcode')).toBeVisible();

  // Nobody answers: it locks by itself.
  await page.getByLabel('Passcode').fill('idle lock pass');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.clock.fastForward('04:00:30');
  await expect(ask).toBeVisible();
  await page.clock.fastForward('00:05:01');
  await expect(page.getByLabel('Passcode')).toBeVisible();
  await ctx.close();
});
