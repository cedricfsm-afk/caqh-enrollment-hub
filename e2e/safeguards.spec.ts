import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';
const TSCA = fileURLToPath(new URL('../tests/fixtures/tsca_blank.pdf', import.meta.url));

test('first-run card ticks itself off; a form lists its defaults; terminating lists live enrollments', async ({ browser }) => {
  const offenders: string[] = [];
  const page = await (await browser.newContext()).newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto('/');
  await page.getByLabel('New passcode').fill('safeguards pass');
  await page.getByLabel('Confirm passcode').fill('safeguards pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();

  const card = page.getByRole('region', { name: 'Get started' });
  await card.getByRole('button', { name: 'Load sample data' }).click();
  await expect(card.getByText('(done)')).toHaveCount(3);
  await card.getByRole('button', { name: 'Done' }).click();
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Show setup steps' }).click();
  await expect(card).toBeVisible();

  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  const scr = page.getByRole('region', { name: 'PDF form filler' });
  await scr.locator('input[type=file]').setInputFiles(TSCA);
  await scr.getByRole('button', { name: 'Auto-Suggest Matches' }).click();
  await scr.getByLabel('Location (for location / assignment fields)').selectOption({ label: 'SAMPLE Lone Star – North Austin' });
  await scr.getByRole('group', { name: 'Providers to generate' }).getByRole('checkbox').nth(1).check();
  await expect(scr.getByRole('note', { name: 'Defaults used' })).toContainText('SAMPLE Lone Star – North Austin');

  await page.getByRole('button', { name: 'Provider Info', exact: true }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Rivera/ }).click();
  await page.getByRole('button', { name: 'Terminate', exact: true }).click();
  const form = page.getByRole('form', { name: 'Terminate provider' });
  await expect(form.getByRole('group', { name: 'Live enrollments to end' }).getByRole('checkbox').first()).toBeChecked();
  await form.getByRole('button', { name: /^Terminate SAMPLE-Rivera/ }).click();
  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  await page.getByRole('button', { name: 'Roster Export', exact: true }).click();
  await expect(page.getByText(/left out because the provider is terminated/)).toBeVisible();
  expect(offenders).toEqual([]);
});
