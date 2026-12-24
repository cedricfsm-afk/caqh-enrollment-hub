import { expect, test, type Page } from '@playwright/test';
import { setUp } from './setup';

async function start(page: Page) {
  await page.goto('/');
  await setUp(page, 'ui fixes pass');
  await page.getByRole('button', { name: 'Load sample data' }).click();
  await expect(page.getByRole('region', { name: 'Get started' }).getByText('(done)')).toHaveCount(3);
}
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name });

test('the top bar fits every window, so Lock is always on screen', async ({ page }) => {
  await start(page);
  const past = () => page.evaluate(() => {
    const lock = document.querySelector('.appbar [aria-label="Lock"]')!.getBoundingClientRect();
    return Math.max(document.documentElement.scrollWidth - window.innerWidth, Math.ceil(lock.right - window.innerWidth), 0);
  });
  const wide: string[] = [];
  for (let width = 1440; width >= 600; width -= 20) {
    await page.setViewportSize({ width, height: 800 });
    if (await past()) wide.push(`${width}: ${await past()}`);
  }
  expect(wide).toEqual([]);
  // A laptop at 125% zoom still gets one row.
  await page.setViewportSize({ width: 1152, height: 720 });
  expect((await page.locator('.appbar').boundingBox())!.height).toBeLessThan(50);
  // Chrome's "Very large" text on a full-width window.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => document.documentElement.style.setProperty('font-size', '131.25%'));
  expect(await past()).toBe(0);
});

test('a bad date is never dropped quietly', async ({ page }) => {
  await start(page);
  const roster = page.getByRole('navigation', { name: 'Provider roster' });
  await roster.getByRole('button', { name: /SAMPLE-Rivera/ }).click();
  const dob = page.getByLabel(/^Date of birth/);
  const before = await dob.inputValue();
  await dob.fill('13-45-2027');
  await dob.press('Tab');
  await expect(page.getByRole('alert')).toHaveText('Not saved. Use MM-DD-YYYY.');

  const asked: string[] = [];
  let answer = false;
  page.on('dialog', (d) => { asked.push(d.message()); void (answer ? d.accept() : d.dismiss()); });
  await tab(page, 'Expirations').click();
  await expect(dob).toHaveValue('13-45-2027');
  await roster.getByRole('button', { name: /SAMPLE-Okafor/ }).click();
  await expect(dob).toHaveValue('13-45-2027');
  expect(asked).toHaveLength(2);

  answer = true;
  await roster.getByRole('button', { name: /SAMPLE-Okafor/ }).click();
  await expect(page.getByRole('heading', { level: 2, name: /SAMPLE-Okafor/ })).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);

  // The Back button asks too, also for a date typed just before it.
  answer = false;
  await dob.fill('99-99-2027');
  await page.evaluate(() => window.history.back());
  await expect.poll(() => asked.length).toBe(4);
  await expect(page.getByRole('heading', { level: 2, name: /SAMPLE-Okafor/ })).toBeVisible();
  await expect(dob).toHaveValue('99-99-2027');
  answer = true;
  await page.evaluate(() => window.history.back());
  await expect(page.getByRole('heading', { level: 2, name: /SAMPLE-Rivera/ })).toBeVisible();
  await expect(dob).toHaveValue(before);
});

test('closing a window opened from a menu returns to the menu button', async ({ page }) => {
  await start(page);
  for (const [menu, item] of [['Data', 'Export Encrypted Backup'], ['Import', /^Payers/], ['Import', /CAQH PDFs/]] as const) {
    const button = page.locator('.appbar-actions').getByRole('button', { name: menu, exact: true });
    await button.click();
    await page.locator('.disclosure-panel').getByRole('button', { name: item }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(button).toBeFocused();
  }
});

test('Roster Export draws 50 rows per payer until asked, and nothing while out of sight', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /Providers Without CAQH/ }).click();
  const imp = page.getByRole('dialog', { name: 'Import providers without CAQH' });
  const place = await page.getByLabel('Facility/Group Name').first().locator('option:checked').textContent();
  const rows = Array.from({ length: 60 }, (_, i) => `SAMPLE-Many${i},Pat,${place}`);
  await imp.getByLabel('Provider file').setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from(['Last_Name,First_Name,Facility_Group_Name', ...rows].join('\r\n')) });
  await imp.getByRole('button', { name: 'Preview' }).click();
  await imp.getByRole('button', { name: 'Add 60 providers' }).click();
  await imp.getByRole('button', { name: 'Open Audit Log' }).click();

  await tab(page, 'Forms & Exports').click();
  await page.getByRole('button', { name: 'Roster Export' }).click();
  const aetna = page.getByRole('region', { name: /^Aetna.* roster$/ });
  await expect(aetna.locator('tbody tr')).toHaveCount(50);
  await aetna.getByRole('button', { name: /^Show all/ }).click();
  await expect.poll(() => aetna.locator('tbody tr').count()).toBeGreaterThan(60);
  await expect(aetna.getByRole('button', { name: /^Show all/ })).toHaveCount(0);

  await tab(page, 'Provider Info').click();
  await expect(page.locator('.roster-panel')).toHaveCount(1);
  await expect(page.locator('.roster-preview')).toHaveCount(0);
  await tab(page, 'Forms & Exports').click();
  await expect.poll(() => aetna.locator('tbody tr').count()).toBeGreaterThan(60);
});

test('the keyboard can skip the top bar, and a form says which box is empty', async ({ page }) => {
  await start(page);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.reload();
  await page.getByLabel('Passcode').fill('ui fixes pass');
  await page.getByRole('button', { name: 'Unlock' }).click();
  const skip = page.getByRole('button', { name: 'Skip to content' });
  await skip.focus();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();

  await page.getByRole('button', { name: 'Add Provider' }).click();
  const dialog = page.getByRole('dialog', { name: 'Add provider' });
  await dialog.getByLabel(/^Last name/).fill('Sample');
  await dialog.getByRole('button', { name: 'Save provider' }).click();
  await expect(dialog.getByLabel(/^First name/)).toBeFocused();
  await expect(dialog.getByLabel(/^First name/)).toHaveAccessibleDescription('Enter the last name and the first name.');
  await expect(dialog.getByLabel(/^Last name/)).not.toHaveAttribute('aria-invalid');
});

test('the Audit Log names people, places and payers, never record IDs', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Audit Log' }).click();
  const log = page.getByRole('region', { name: 'Audit log' });
  await expect(log.getByText('Enrollment: SAMPLE-Rivera, Alicia · SAMPLE Lone Star – North Austin · Aetna')).toBeVisible();
  await expect(log.getByText(/sample-prov/)).toHaveCount(0);
  await log.getByLabel('Filter audit log').fill('aetna');
  await expect(log.getByRole('listitem')).toHaveCount(1);
});
