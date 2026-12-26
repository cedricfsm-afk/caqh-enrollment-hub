import { expect, test, type Page } from '@playwright/test';
import { setUp } from './setup';

const tab = (page: Page, name: RegExp) => page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name });
const sample = async (page: Page) => {
  await page.goto('/');
  await setUp(page, 'test-passcode-1');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
};

test('a new address leads to a list of who to tell, which stays on Today until done', async ({ page }) => {
  await sample(page);
  await page.getByRole('button', { name: 'Edit location' }).click();
  const form = page.getByRole('dialog', { name: 'Edit location' });
  await form.getByLabel('Service address 1').fill('99 New Example Rd');
  await form.getByRole('button', { name: 'Save location' }).click();
  const ask = page.getByRole('dialog', { name: 'Report a change' });
  await expect(ask.getByLabel('Details')).toHaveValue(/1200 Example Pkwy → 99 New Example Rd/);
  await expect(ask.getByRole('table', { name: 'Who to tell' })).toContainText('NPI Registry');
  await ask.getByRole('button', { name: /^Track \d+ to tell/ }).click();
  await expect(ask).toHaveCount(0);

  await tab(page, /Today/).click();
  await page.getByRole('button', { name: /See who to tell/ }).click();
  const card = page.getByRole('region', { name: /Practice address changed/ });
  const told = card.getByRole('button', { name: /told today/ });
  await expect(told).not.toHaveCount(0);
  for (let n = await told.count(); n > 0; n--) {
    await told.first().click();
    await expect(told).toHaveCount(n - 1);
  }
  await expect(page.getByRole('button', { name: 'Show finished (1)' })).toBeVisible();
  await tab(page, /Today/).click();
  await expect(page.getByRole('button', { name: /See who to tell/ })).toHaveCount(0);
});

test('contract and payment setup is saved with its file and shows in Expirations', async ({ page }) => {
  await sample(page);
  await tab(page, /Payers/).click();
  await page.getByRole('button', { name: 'Contracts & Payments' }).click();
  await page.getByRole('button', { name: /Edit setup with Aetna/ }).click();
  const d = page.getByRole('dialog', { name: 'Contract and payment setup' });
  await d.getByLabel('Status').selectOption('Signed');
  await d.getByLabel('Renews or ends').fill('01-15-2031');
  await d.getByLabel(/^EFT/).selectOption('Active');
  await d.getByTestId('file-Contract').setInputFiles({ name: 'aetna-contract.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgo=', 'base64') });
  await expect(d.getByRole('button', { name: /Open Contract file/ })).toBeVisible();
  await d.getByRole('button', { name: 'Save' }).click();
  const row = page.getByRole('row', { name: /Aetna/ });
  await expect(row).toContainText('Signed');
  await expect(row).toContainText('01-15-2031');
  await tab(page, /Expirations/).click();
  await expect(page.getByRole('table', { name: 'Action queue' }).getByRole('row', { name: /Payer Contract/ })).toContainText('Aetna');
});

test('own tasks and a first day show on Today', async ({ page }) => {
  await sample(page);
  await tab(page, /Provider Info/).click();
  await expect(page.getByRole('heading', { name: /SAMPLE-/ }).first()).toBeVisible();
  await page.getByRole('button', { name: /SAMPLE-Rivera/ }).first().click();
  const d = new Date(Date.now() + 40 * 86_400_000);
  const soon = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}-${d.getFullYear()}`;
  const box = page.getByLabel(/^First day at SAMPLE Lone Star/);
  await box.fill(soon);
  await box.blur();
  await expect(page.getByText(/^Not ready by/)).toContainText('Aetna (Submitted)');
  await tab(page, /Today/).click();
  await expect(page.getByRole('table', { name: 'Do now' }).getByRole('row', { name: /Start date/ })).toContainText('SAMPLE-Rivera');

  await page.getByRole('button', { name: 'Add a task' }).click();
  const t = page.getByRole('dialog', { name: 'Add a task' });
  await t.getByLabel('What needs doing').fill('Ask for the new lease');
  await t.getByRole('button', { name: 'Save task' }).click();
  await page.getByRole('button', { name: 'Done: Ask for the new lease' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Done: Ask for the new lease' })).toBeVisible();
});
