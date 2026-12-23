import { expect, test } from '@playwright/test';

const ORIGIN = 'http://localhost:4173';

test('import existing enrollments from a CSV file, then undo it; add payers from a list', async ({ browser }) => {
  const offenders: string[] = [];
  const page = await (await browser.newContext()).newPage();
  page.on('request', (r) => {
    const u = new URL(r.url());
    if (!['data:', 'blob:'].includes(u.protocol) && u.origin !== ORIGIN) offenders.push(r.url());
  });
  await page.goto('/');
  await page.getByLabel('New passcode').fill('enroll import pass');
  await page.getByLabel('Confirm passcode').fill('enroll import pass');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Rivera/ }).click();
  const cigna = page.getByRole('checkbox', { name: 'Enroll in Cigna' });
  await expect(cigna).not.toBeChecked();
  const location = (await page.getByLabel('Facility/Group Name').first().locator('option:checked').textContent())!;

  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /Existing Enrollments/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Import existing enrollments' });
  const csv = `Provider Name,Location,Payer,Status,Date Submitted\r\n"SAMPLE-Rivera, Alicia",${location},Cigna,Submitted,1/5/2026\r\n"SAMPLE-Nobody, Pat",${location},Cigna,Submitted,\r\n`;
  await dialog.getByLabel('Enrollment file').setInputFiles({ name: 'tracker.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await dialog.getByRole('button', { name: 'Preview' }).click();
  await expect(dialog.getByRole('button', { name: 'Error 1' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Import 1 row' }).click();
  await expect(dialog.getByRole('status')).toContainText('Added 1 enrollment');
  await dialog.getByRole('button', { name: 'Open Audit Log' }).click();
  await page.getByRole('button', { name: /BULK_ENROLLMENT_IMPORT/ }).click();
  await page.getByRole('button', { name: 'Undo whole import' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Undid the import' })).toBeVisible();
  await page.getByRole('button', { name: 'Provider Info', exact: true }).click();
  await expect(cigna).not.toBeChecked();

  // Many payers at once: Wellpoint is already there under another name.
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /^Payers/ }).click();
  const payers = page.getByRole('dialog', { name: 'Add payers' });
  await payers.getByLabel(/Or paste a list/).fill('Wellpoint\nAmbetter');
  await payers.getByRole('button', { name: 'Use pasted rows' }).click();
  await payers.getByRole('button', { name: 'Add 1 payer' }).click();
  await payers.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('checkbox', { name: 'Enroll in Ambetter' })).toBeVisible();
  expect(offenders).toEqual([]);
});
