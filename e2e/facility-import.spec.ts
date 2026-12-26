import { expect, test } from '@playwright/test';
import { setUp } from './setup';

/** Set to a folder to save pictures of each step. */
const SHOTS = process.env.SHOTS;

test('groups and facilities: import a list, open one, undo the list', async ({ page }) => {
  const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
  await page.goto('/');
  await setUp(page, 'facility pass');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(page.getByRole('button', { name: /SAMPLE-Okafor/ })).toBeVisible();

  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await shot('1-menu');
  await page.getByRole('button', { name: /Groups and Facilities/ }).click();
  const imp = page.getByRole('dialog', { name: 'Import groups and facilities' });
  await expect(imp.getByRole('heading', { name: 'How it works' })).toBeVisible();
  await shot('2-choose-file');
  await imp.getByLabel('Group and facility file').setInputFiles({ name: 'facilities.csv', mimeType: 'text/csv', buffer: Buffer.from([
    'Clinic Name,Group Name,Group NPI,Tax ID,Address,City,State,Zip,Phone,CLIA',
    'SAMPLE Lakeside Clinic,SAMPLE Mountain Health LLC,1234567893,98-7654321,55 Lake Ave,Boulder,Colorado,80301,(303) 555-0110,',
    'SAMPLE Lone Star – North Austin,,1333444556,99-1234567,"1200 Example Parkway, Suite 210",Austin,TX,78758,(512) 555-0177,45D0000000',
    'SAMPLE Heart Center,,,,6500 Sample Boulevard,Houston,TX,77030,,',
    'SAMPLE Typo Clinic,,1234567890,,1 Elm St,Boston,MA,2110,,',
  ].join('\r\n')) });
  await expect(imp.getByLabel('CLIA number')).toBeVisible();
  await shot('3-match-columns');
  await imp.getByRole('button', { name: 'Preview' }).click();
  await expect(imp.getByRole('button', { name: 'Check 1' })).toBeVisible();
  await expect(imp.getByRole('button', { name: 'Error 1' })).toBeVisible();
  await shot('4-check');
  await imp.getByRole('button', { name: 'Add 1 location, update 1' }).click();
  await imp.getByRole('button', { name: 'Open the first one' }).click();
  await expect(page.getByRole('heading', { level: 2, name: 'SAMPLE Lakeside Clinic' })).toBeVisible();
  await expect(page.getByTestId('facility-service_state')).toContainText('CO');
  await shot('5-facility-info');
  await page.getByLabel('Facility/Group Name').selectOption({ label: 'SAMPLE Lone Star – North Austin' });
  await expect(page.getByTestId('facility-clia_number')).toContainText('45D0000000');
  await expect(page.getByTestId('facility-service_phone')).toContainText('(512) 555-0100');

  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Audit Log' }).click();
  await page.getByRole('button', { name: /BULK_LOCATION_IMPORT/ }).click();
  page.on('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Undo whole import' }).click();
  await page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name: 'Facility Info' }).click();
  await expect(page.getByLabel('Facility/Group Name').locator('option')).toHaveCount(2);
  await page.getByLabel('Facility/Group Name').selectOption({ label: 'SAMPLE Lone Star – North Austin' });
  await expect(page.getByTestId('facility-clia_number')).not.toContainText('45D0000000');
});
