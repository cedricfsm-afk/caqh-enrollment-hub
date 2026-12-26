import { expect, test, type Page } from '@playwright/test';
import { setUp } from './setup';

/** Every row as Chrome keeps it, without the app's own code in between. */
const onDisk = (page: Page) => page.evaluate(() => new Promise<string>((done, fail) => {
  const open = indexedDB.open('caqh-hub');
  open.onerror = () => fail(open.error);
  open.onsuccess = () => {
    const names = [...open.result.objectStoreNames];
    const tx = open.result.transaction(names);
    const all: Record<string, unknown[]> = {};
    for (const n of names) tx.objectStore(n).getAll().onsuccess = (e) => { all[n] = (e.target as IDBRequest<unknown[]>).result; };
    tx.oncomplete = () => { open.result.close(); done(JSON.stringify(all)); };
  };
}));

test('nothing about a provider is readable in the browser’s storage, and all of it is back after unlocking', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'long enough');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('region', { name: 'Get started' }).getByText('(done)')).toHaveCount(3);
  await expect(page.getByText(/SAMPLE-Rivera/).first()).toBeVisible();

  const disk = await onDisk(page);
  expect(disk).toContain('sample-prov-1'); // the rows are there
  for (const word of ['SAMPLE-', 'Rivera', 'Lone Star', 'legal_last_name', 'dob', 'snapshot_before']) expect(disk).not.toContain(word);

  await page.reload();
  await page.getByLabel('Passcode').fill('long enough');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await expect(page.getByText(/SAMPLE-Rivera/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByText('Encryption: on.')).toBeVisible();
});
