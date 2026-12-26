import { expect, test, type Page } from '@playwright/test';
import { setUp } from './setup';

const tab = (page: Page, name: RegExp) => page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name });
const shot = async (page: Page, name: string) => { if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${name}.png` }); };

test('claims, references, courses, privileges, monthly license check and appeal deadline', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'test-passcode-1');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Rivera/ }).click();

  const claims = page.getByRole('region', { name: 'Claims and board actions' });
  await claims.getByRole('button', { name: 'Add claim' }).click();
  let d = page.getByRole('dialog', { name: 'Add claim' });
  await d.getByLabel(/^Status/).selectOption('Dismissed');
  await d.getByLabel(/^What happened/).fill('Made-up claim');
  await d.getByRole('button', { name: 'Save claim' }).click();
  await expect(claims.getByRole('row', { name: /Dismissed/ })).toContainText('Made-up claim');

  const refs = page.getByRole('region', { name: 'References' });
  await refs.getByRole('button', { name: 'Add reference' }).click();
  d = page.getByRole('dialog', { name: 'Add reference' });
  await d.getByLabel(/^Name/).fill('SAMPLE Robin');
  await d.getByLabel('Asked on').fill('12-01-2026');
  await d.getByRole('button', { name: 'Save reference' }).click();
  await expect(refs.getByRole('row', { name: /SAMPLE Robin/ })).toContainText('Asked 12-01-2026');

  const cme = page.getByRole('region', { name: 'Training and CME' });
  await cme.getByLabel('Hours TX needs').fill('24');
  await cme.getByLabel('Hours TX needs').blur();
  await cme.getByRole('button', { name: 'Add course' }).click();
  d = page.getByRole('dialog', { name: 'Add course' });
  await d.getByLabel(/^Course/).fill('SAMPLE opioid course');
  await d.getByLabel(/^Type/).selectOption('DEA training');
  await d.getByLabel(/^Date done/).fill('10-01-2026');
  await d.getByLabel(/^Hours/).fill('8');
  await d.getByRole('button', { name: 'Save course' }).click();
  await expect(cme.getByText('8, 16 to go')).toBeVisible();
  await expect(cme.locator('.dea-training .badge')).toHaveText('Done');
  await cme.scrollIntoViewIfNeeded();
  await shot(page, '7-cme');

  const hosp = page.getByRole('region', { name: 'Hospital privileges' });
  await hosp.getByRole('button', { name: 'Add hospital' }).click();
  d = page.getByRole('dialog', { name: 'Add hospital' });
  await d.getByLabel(/^Hospital name/).fill('SAMPLE General Hospital');
  await d.getByLabel('Status').selectOption('Active');
  await d.getByLabel('Reappointment due').fill('02-01-2031');
  await shot(page, '8-add-hospital');
  await d.getByRole('button', { name: 'Save hospital' }).click();
  await hosp.scrollIntoViewIfNeeded();
  await shot(page, '9-hospital-and-claims');
  await page.getByRole('region', { name: 'Verification log' }).scrollIntoViewIfNeeded();
  await shot(page, '10-verification');

  await tab(page, /Expirations/).click();
  await expect(page.getByRole('table', { name: 'Action queue' }).getByRole('row', { name: /Hospital Privileges/ })).toContainText('02-01-2031');

  await tab(page, /Today/).click();
  await page.getByRole('button', { name: 'Check licenses' }).click();
  const lic = page.getByRole('dialog', { name: 'License check' });
  await lic.getByLabel('Tick all').check();
  await shot(page, '11-license-check');
  await lic.getByRole('button', { name: /^Mark \d+ active today/ }).click();
  await expect(lic.getByText(/licenses were looked up in the last month/)).toBeVisible();
  await lic.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('table', { name: 'Do now' }).getByRole('button', { name: /^Open SAMPLE-Nguyen.*UHC/ }).click();
  await page.getByLabel('Appeal by').fill('01-10-2031');
  await page.getByLabel('Appeal by').blur();
  await shot(page, '12-appeal');
  await tab(page, /Today/).click();
  await expect(page.getByRole('table', { name: 'Do now' }).getByRole('row', { name: /Fix denial/ })).toContainText('01-10-2031');
});
