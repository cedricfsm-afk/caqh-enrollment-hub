import { readFileSync } from 'node:fs';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { setUp } from './setup';

const ORIGIN = 'http://localhost:4173';
const offenders: string[] = [];
async function open(browser: Browser, path: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto(path);
  return page;
}
/** The sample data is all in: its last step ticks off the setup card. */
const sampleIn = (page: Page) => expect(page.getByRole('region', { name: 'Get started' }).getByText('(done)')).toHaveCount(3);
async function setUpHq(page: Page) {
  await page.getByLabel('New passcode').fill('hq passcode');
  await page.getByLabel('Confirm passcode').fill('hq passcode');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByLabel('I saved my recovery code').check();
  await page.getByRole('button', { name: 'Open HQ' }).click();
  await expect(page.getByTestId('hq')).toBeVisible();
}

test('a teammate in another browser sends work to HQ; customers and backup hold', async ({ browser }) => {
  const lead = await open(browser, '/');
  await setUp(lead, 'lead passcode', 'Lead Sample');
  await lead.getByRole('button', { name: 'Settings', exact: true }).click();
  await lead.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await sampleIn(lead);

  await lead.goto('/hq/');
  await setUpHq(lead);
  // HQ can't read the app's records. The app hands over a status after a yes.
  await expect(lead.getByText('Your own work is not showing here.')).toBeVisible();
  await lead.getByRole('link', { name: 'Open ProviderKeep' }).click();
  await lead.getByLabel('Passcode').fill('lead passcode');
  await lead.getByRole('button', { name: 'Unlock' }).click();
  await lead.getByRole('button', { name: 'Show in HQ' }).click();
  await expect(lead.getByRole('status', { name: 'Show work in HQ' })).toHaveCount(0);
  await expect.poll(() => lead.evaluate(() => new Promise((done) => {
    const open = indexedDB.open('caqh-hub');
    open.onsuccess = () => { const r = open.result.transaction('meta').objectStore('meta').get('hq_status'); r.onsuccess = () => { open.result.close(); done(!!r.result); }; };
  }))).toBe(true);
  await lead.goto('/hq/');
  await lead.getByLabel('HQ passcode').fill('hq passcode');
  await lead.getByRole('button', { name: 'Unlock' }).click();
  const everyone = lead.getByRole('table', { name: 'Everyone' });
  await expect(everyone.getByRole('row', { name: /Lead Sample \(you\).*Live from this browser/ })).toBeVisible();
  await lead.getByRole('button', { name: 'Add Team Member' }).click();
  await lead.getByLabel('Name', { exact: true }).last().fill('Ben Sample');
  await lead.getByRole('button', { name: 'Make Invite Code' }).click();
  await expect(lead.getByTestId('invite-code')).toContainText('PKHQ1.');
  const code = (await lead.getByTestId('invite-code').textContent())!;
  await lead.getByRole('button', { name: 'Done' }).click();
  await expect(everyone.getByRole('row', { name: /Ben Sample.*No file yet/ })).toBeVisible();

  const mate = await open(browser, '/');
  await setUp(mate, 'mate passcode', 'Ben');
  await mate.getByRole('button', { name: 'Settings', exact: true }).click();
  await mate.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await sampleIn(mate);
  await mate.getByRole('button', { name: 'Data', exact: true }).click();
  await mate.getByRole('button', { name: 'Send Status to HQ' }).click();
  await mate.getByLabel('Invite code').fill(code.slice(0, 50));
  await mate.getByRole('button', { name: 'Continue' }).click();
  await expect(mate.getByRole('alert')).toContainText('not a full invite code');
  await mate.getByLabel('Invite code').fill(code);
  await mate.getByRole('button', { name: 'Continue' }).click();
  await expect(mate.getByText('sending as Ben Sample')).toBeVisible();
  const [status] = await Promise.all([mate.waitForEvent('download'), mate.getByRole('button', { name: 'Save Status File' }).click()]);
  expect(status.suggestedFilename()).toMatch(/^providerkeep-status-ben-sample-\d{4}-\d{2}-\d{2}\.json$/);
  const sent = await status.path();
  expect(readFileSync(sent, 'utf8')).not.toContain('SAMPLE');

  await lead.getByLabel('Status files').setInputFiles(sent);
  await expect(lead.getByText('Updated Ben Sample.')).toBeVisible();
  await expect(everyone.getByRole('row', { name: /Ben Sample.*Today/ })).toBeVisible();
  await lead.getByRole('button', { name: 'Show work of Ben Sample' }).click();
  await expect(lead.getByRole('table', { name: 'Needs attention first' }).getByRole('row', { name: /Lead Sample/ })).toHaveCount(0);

  await lead.getByRole('button', { name: 'Customers' }).click();
  await lead.getByRole('button', { name: 'Add Customer' }).click();
  const form = lead.getByRole('dialog', { name: 'Add Customer' });
  await form.getByLabel('Name').fill('Dana Example');
  await form.getByLabel('Renews on').fill('13-45-2027');
  await form.getByRole('button', { name: 'Save customer' }).click();
  await expect(form.getByRole('alert')).toContainText('Not saved. Use MM-DD-YYYY.');
  await form.getByLabel('Renews on').fill('02-10-2099');
  await form.getByLabel('Status').selectOption('Active');
  await form.getByRole('button', { name: 'Save customer' }).click();
  await expect(lead.getByRole('row', { name: /Dana Example.*Active.*02-10-2099/ })).toBeVisible();
  await lead.goBack();
  await expect(lead.getByRole('heading', { name: 'My Team' })).toBeVisible();
  await expect(lead.getByRole('combobox', { name: /^Name/ })).toHaveValue(/.+/); // the filter is still on Ben

  await lead.getByRole('button', { name: 'Backup', exact: true }).click();
  const [backup] = await Promise.all([lead.waitForEvent('download'), lead.getByRole('button', { name: 'Save HQ Backup' }).click()]);
  await lead.getByRole('button', { name: 'Close' }).click();
  await lead.getByRole('button', { name: 'Lock' }).click();
  await expect(lead.getByRole('heading', { name: 'HQ is locked' })).toBeVisible();

  const fresh = await open(browser, '/hq/');
  await fresh.getByRole('button', { name: 'I have an HQ backup' }).click();
  await fresh.getByLabel('HQ backup file').setInputFiles(await backup.path());
  await fresh.getByLabel('Its passcode or recovery code').fill('hq passcode');
  await fresh.getByRole('button', { name: 'Restore', exact: true }).click();
  await expect(fresh.getByRole('row', { name: /Ben Sample.*Today/ })).toBeVisible();
  await fresh.getByRole('button', { name: 'Customers' }).click();
  await expect(fresh.getByText('Dana Example')).toBeVisible();
  expect(offenders).toEqual([]);
});

test('HQ and the app each open their own page with no internet', async ({ browser }) => {
  const page = await open(browser, '/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller || navigator.serviceWorker.ready.then((r) => !!r.active));
  await page.context().setOffline(true);
  await page.goto('/hq/');
  await expect(page.getByRole('heading', { name: 'Set up ProviderKeep HQ' })).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Welcome to ProviderKeep' })).toBeVisible();
});
