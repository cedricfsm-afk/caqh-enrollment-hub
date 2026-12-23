import { expect, test } from '@playwright/test';

test('logins: save, find from the provider, show, copy, edit, delete and undo', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.clock.install();
  await page.goto('/');
  await page.getByLabel('New passcode').fill('logins pass');
  await page.getByLabel('Confirm passcode').fill('logins pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Okafor/ }).click();
  await page.getByRole('region', { name: 'Provider details' }).getByRole('button', { name: 'Logins' }).click();

  const view = page.getByRole('region', { name: 'Logins' });
  const edit = view.getByRole('button', { name: /^Edit .* login$/ });
  await expect(edit).toHaveCount(1);
  await expect(view.getByText('sample.dokafor')).toHaveCount(0);
  await expect(view.getByText('Sample-Only-3!')).toHaveCount(0);

  await view.getByRole('button', { name: 'Add login', exact: true }).click();
  const box = page.getByRole('dialog', { name: 'Add login' });
  await box.getByLabel('Site').fill('pecos');
  await expect(box.getByLabel('Link')).toHaveValue('https://pecos.cms.hhs.gov/pecos/login.do');
  await expect(box.getByText(/does not allow shared accounts/)).toBeVisible();
  await box.getByLabel('Username').fill('sample.surrogate');
  await box.getByLabel('Password', { exact: true }).fill('Sample-Only-9!');
  await box.getByLabel('Notes').fill('PIN 0000');
  await box.getByRole('button', { name: 'Save login' }).click();
  await expect(view.getByRole('status')).toHaveText('Saved the pecos login.');

  await view.getByRole('button', { name: 'Copy pecos password' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('Sample-Only-9!');
  await expect(view.getByText('Sample-Only-9!')).toHaveCount(0);
  await view.getByRole('button', { name: 'Copy pecos username' }).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe('sample.surrogate');
  await expect(view.getByText('sample.surrogate')).toHaveCount(0);
  await view.getByRole('button', { name: 'Show pecos login' }).click();
  await expect(view.getByText('sample.surrogate')).toBeVisible();
  await expect(view.getByText('Sample-Only-9!')).toBeVisible();
  await expect(view.getByText('PIN 0000')).toBeVisible();
  await page.clock.runFor(31_000);
  await expect(view.getByText('sample.surrogate')).toHaveCount(0);
  await expect(view.getByText('Sample-Only-9!')).toHaveCount(0);

  await view.getByRole('button', { name: 'Edit pecos login' }).click();
  await page.getByRole('button', { name: 'Delete login' }).click();
  await page.getByRole('alertdialog', { name: 'Confirm delete' }).getByRole('button', { name: 'Delete' }).click();
  await expect(edit).toHaveCount(1);

  await view.getByRole('button', { name: 'Show all' }).click();
  await view.getByLabel('Search').fill('rivera avail');
  await expect(edit).toHaveCount(1);
  await expect(view.getByRole('button', { name: 'Edit Availity login' })).toBeVisible();

  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Audit Log' }).click();
  await page.getByRole('button', { name: /DELETE.*pecos, SAMPLE-Okafor/ }).click();
  await page.getByRole('button', { name: 'Revert', exact: true }).click();
  await page.getByRole('button', { name: 'Lock', exact: true }).click();
  await page.getByLabel('Passcode').fill('logins pass');
  await page.keyboard.press('Enter');
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Logins' }).click();
  await view.getByLabel('Search').fill('surrogate');
  await expect(view.getByRole('button', { name: 'Edit pecos login' })).toBeVisible();
  await expect(edit).toHaveCount(1);
});
