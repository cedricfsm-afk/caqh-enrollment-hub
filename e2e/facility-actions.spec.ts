import { expect, test } from '@playwright/test';
import { setUp } from './setup';

/** Set to a folder to save pictures of each step. */
const SHOTS = process.env.SHOTS;

test('terminate, reactivate, delete and undo a facility', async ({ page }) => {
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
  const tab = (name: string) => page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name }).click();
  await page.goto('/');
  await setUp(page, 'facility pass');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('button', { name: /SAMPLE-Okafor/ })).toBeVisible();
  await tab('Facility Info');
  const pick = page.getByLabel('Facility/Group Name');
  await pick.selectOption({ label: 'SAMPLE Lone Star – North Austin' });
  const heading = page.getByRole('heading', { level: 2, name: 'SAMPLE Lone Star – North Austin' });
  await expect(heading).toBeVisible();

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Terminate', exact: true }).click();
  const form = page.getByRole('form', { name: 'Terminate facility' });
  await expect(form.getByRole('group', { name: 'Live enrollments to end' })).toBeVisible();
  await shot('1-terminate');
  await form.getByRole('button', { name: /^Terminate SAMPLE/ }).click();
  await expect(page.getByTestId('facility-terminated')).toBeVisible();
  await expect(pick.locator('optgroup[label="Terminated"] option')).toHaveCount(1);
  await shot('2-terminated');

  await tab('Forms & Exports');
  await page.getByRole('button', { name: 'Roster Export', exact: true }).click();
  await expect(page.getByText(/left out because the provider or facility is terminated/)).toBeVisible();
  await shot('3-roster');

  await tab('Facility Info');
  await page.getByRole('button', { name: 'Reactivate' }).click();
  await expect(page.getByTestId('facility-terminated')).toHaveCount(0);

  await page.getByRole('button', { name: 'More', exact: true }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  const dlg = page.getByRole('dialog', { name: 'Delete facility' });
  await expect(dlg.getByText(/payer enrollment/)).toBeVisible();
  await shot('4-delete');
  await dlg.getByRole('button', { name: 'Delete facility' }).click();
  await expect(heading).toHaveCount(0);
  await expect(pick.locator('option')).toHaveCount(1);

  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Audit Log' }).click();
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: /DELETE.*North Austin/ }).first().click();
  await page.getByRole('button', { name: /^Revert/ }).first().click();
  await tab('Facility Info');
  await expect(pick.locator('option')).toHaveCount(2);
});
