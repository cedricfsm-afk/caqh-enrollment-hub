import { expect, test } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';

test('Find a Form: search by payer, state, who and specialty, then go fill it, with no outside requests', async ({ page }) => {
  const offenders: string[] = [];
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto('/');
  await page.getByLabel('New passcode').fill('find form pass');
  await page.getByLabel('Confirm passcode').fill('find form pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Forms & Exports', exact: true }).click();
  await page.getByRole('button', { name: 'Find a Form', exact: true }).click();

  const scr = page.getByRole('region', { name: 'Find a form' });
  await scr.getByRole('combobox', { name: 'State' }).selectOption('TX');
  await scr.getByRole('searchbox').fill('superior');
  await scr.getByRole('combobox', { name: 'Form is for' }).selectOption('group');
  await scr.getByRole('combobox', { name: 'Specialty' }).selectOption('hospital');
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/2-superior-hospital.png` });
  await expect(scr.getByRole('row', { name: /Hospital Credentialing Application/ })).toBeVisible();
  await expect(scr.getByRole('link', { name: /Hospital Credentialing Application/ })).toHaveAttribute('href', /^https:\/\/www\.superiorhealthplan\.com\//);
  await scr.getByRole('button', { name: /^Fill it: Superior HealthPlan, Hospital Credentialing Application/ }).click();
  await expect(page.getByRole('region', { name: 'PDF form filler' })).toBeVisible();

  // The search is still there on the way back.
  await page.getByRole('button', { name: 'Find a Form', exact: true }).click();
  await expect(scr.getByRole('searchbox')).toHaveValue('superior');
  await scr.getByRole('button', { name: 'Clear' }).click();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/1-all.png` });
  expect(offenders).toEqual([]);
});
