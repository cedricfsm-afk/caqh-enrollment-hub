import { expect, test } from '@playwright/test';

test('providers without CAQH: type one in, import a list, undo the list', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('New passcode').fill('no caqh pass');
  await page.getByLabel('Confirm passcode').fill('no caqh pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  const roster = page.getByRole('navigation', { name: 'Provider roster' });
  await expect(roster.getByRole('button', { name: /SAMPLE-Okafor/ })).toBeVisible();

  await page.getByRole('button', { name: /Add Provider/ }).click();
  const add = page.getByRole('dialog', { name: 'Add provider' });
  await add.getByLabel(/^Last name/).fill('SAMPLE-Santos');
  await add.getByLabel(/^First name/).fill('Maria');
  await add.getByRole('checkbox', { name: 'SAMPLE Lone Star – North Austin' }).check();
  await add.getByRole('button', { name: 'Save provider' }).click();
  await expect(page.getByRole('heading', { level: 2, name: /SAMPLE-Santos/ })).toBeVisible();
  await expect(page.getByText(/No CAQH profile/).first()).toBeVisible();
  await expect(page.getByLabel('CAQH Status')).toHaveCount(0);

  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /Providers Without CAQH/ }).click();
  const imp = page.getByRole('dialog', { name: 'Import providers without CAQH' });
  await imp.getByLabel('Provider file').setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from(
    'Last_Name,First_Name,Facility_Group_Name\r\nSAMPLE-Lee,David,SAMPLE Lone Star – North Austin\r\nSAMPLE-Santos,Maria,\r\n') });
  await imp.getByRole('button', { name: 'Preview' }).click();
  await expect(imp.getByRole('button', { name: 'Check 1' })).toBeVisible();
  await imp.getByRole('button', { name: 'Add 1 provider' }).click();
  await imp.getByRole('button', { name: 'Open Audit Log' }).click();
  await page.getByRole('button', { name: /BULK_PROVIDER_IMPORT/ }).click();
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Undo whole import' }).click();
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Provider Info' }).click();
  await expect(roster.getByRole('button', { name: /SAMPLE-Santos/ })).toBeVisible();
  await expect(roster.getByRole('button', { name: /SAMPLE-Lee/ })).toHaveCount(0);
});
