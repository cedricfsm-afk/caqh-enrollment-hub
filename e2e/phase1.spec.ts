import { expect, test, type Page } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';
const FIXTURE = 'tests/fixtures/caqh_sample_a.pdf';

function guardNetwork(page: Page, offenders: string[]) {
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
}

async function setPasscode(page: Page, pass: string) {
  await page.goto('/');
  await page.getByLabel('New passcode').fill(pass);
  await page.getByLabel('Confirm passcode').fill(pass);
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
}

test('phase 1 smoke: import, assign, enroll, back up and restore, all local', async ({ browser }) => {
  const offenders: string[] = [];
  const ctx1 = await browser.newContext({ acceptDownloads: true });
  const page = await ctx1.newPage();
  guardNetwork(page, offenders);
  await setPasscode(page, 'first passcode');

  await page.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu

  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  const roster = page.getByRole('navigation', { name: 'Provider roster' });
  // Grouped by location: Nguyen works at both sample locations, so 3 providers make 4 rows.
  await expect(roster.getByRole('button', { name: /SAMPLE-/ })).toHaveCount(4);

  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /CAQH PDFs/ }).click();
  await page.getByLabel('CAQH PDFs', { exact: true }).setInputFiles(FIXTURE);
  const review = page.getByRole('dialog', { name: 'Review CAQH import' });
  await expect(review).toContainText('new provider SAMPLE-Castillo, Marisol');
  await review.getByRole('button', { name: 'Apply' }).click();
  await roster.getByRole('button', { name: /SAMPLE-Castillo, Marisol/ }).click();
  const details = page.getByRole('region', { name: 'Provider details' });
  await expect(details.getByRole('heading', { level: 2 })).toHaveText('SAMPLE-Castillo, Marisol, MD');
  await expect(details.getByText('Needs Review')).toHaveCount(0);

  const locs = details.getByRole('region', { name: 'Location assignments' });
  // Checkboxes reflect saved state, so click and wait for the save rather than .check().
  await locs.getByRole('checkbox', { name: /North Austin/ }).click();
  await expect(locs.getByRole('checkbox', { name: /North Austin/ })).toBeChecked();
  await locs.getByRole('checkbox', { name: /Houston/ }).click();
  await expect(locs.getByRole('checkbox', { name: /Houston/ })).toBeChecked();

  await page.getByLabel('Facility/Group Name').selectOption({ label: 'SAMPLE Lone Star – North Austin' });
  await page.getByRole('checkbox', { name: 'Enroll in TMHP' }).click();
  await expect(page.getByRole('row', { name: /^TMHP\b.*Draft/ })).toBeVisible();

  await page.getByRole('banner').getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('banner').getByRole('button', { name: 'Export Encrypted Backup' }).click();
  // A separate backup passphrase (the default would reuse the app passcode).
  await page.getByLabel('Use my app passcode for this backup').uncheck();
  await page.getByLabel('Backup passphrase').fill('backup phrase');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('dialog', { name: 'Export backup' }).getByRole('button', { name: 'Export', exact: true }).click()]);
  expect(download.suggestedFilename()).toMatch(/^caqh-roster-backup-\d{4}-\d{2}-\d{2}\.enc\.json$/);
  // outputPath must stay ASCII: Chrome's file chooser drops paths with characters like an em dash.
  const backupPath = test.info().outputPath(download.suggestedFilename());
  await download.saveAs(backupPath);
  await expect(page.getByRole('status', { name: 'Backup reminder' })).toHaveCount(0);
  await ctx1.close();

  // A brand-new browser profile: nothing carries over except the backup file.
  const ctx2 = await browser.newContext();
  const page2 = await ctx2.newPage();
  guardNetwork(page2, offenders);
  await setPasscode(page2, 'second passcode');
  await expect(page2.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-/ })).toHaveCount(0);
  await page2.getByRole('button', { name: 'Data', exact: true }).click(); // backup + sample tools live in the Data menu
  await page2.getByRole('button', { name: 'Restore Backup' }).click();
  await page2.locator('input[type=file][accept*=json]').setInputFiles(backupPath);
  await page2.getByLabel('Try my app passcode').uncheck();
  await page2.getByLabel('Backup passphrase').fill('backup phrase');
  await page2.getByRole('button', { name: 'Preview' }).click();
  await page2.getByRole('dialog', { name: 'Restore preview' }).getByRole('button', { name: 'Replace All' }).click();
  await page2.getByRole('dialog', { name: 'Restore backup' }).getByRole('button', { name: 'Close' }).click();

  const roster2 = page2.getByRole('navigation', { name: 'Provider roster' });
  await expect(roster2.getByRole('button', { name: /SAMPLE-Castillo/ })).toHaveCount(2); // at both locations
  await expect(roster2.getByRole('button', { name: /SAMPLE-/ })).toHaveCount(6);
  await roster2.getByRole('button', { name: /SAMPLE-Castillo/ }).first().click();
  const locs2 = page2.getByRole('region', { name: 'Location assignments' });
  await expect(locs2.getByRole('checkbox', { name: /North Austin/ })).toBeChecked();
  await expect(locs2.getByRole('checkbox', { name: /Houston/ })).toBeChecked();
  await page2.getByLabel('Facility/Group Name').selectOption({ label: 'SAMPLE Lone Star – North Austin' });
  await expect(page2.getByRole('checkbox', { name: 'Enroll in TMHP' })).toBeChecked();

  const ssn = page2.getByTestId('ssn-field');
  await expect(ssn).toContainText('***-**-1234');
  await ssn.getByRole('button', { name: 'Reveal' }).click();
  await expect(ssn).toContainText('900-77-1234');
  await ctx2.close();

  expect(offenders).toEqual([]);
});
