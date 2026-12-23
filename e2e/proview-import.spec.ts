import { expect, test } from '@playwright/test';

// Synthetic copies of the two real CAQH PDF layouts (fake values only). PROVIEW_PDF tries a local file instead.
const LAYOUTS = process.env.PROVIEW_PDF ? [['local', process.env.PROVIEW_PDF, '']] : [
  ['ProView print', 'tests/fixtures/caqh_proview_sample.pdf', ' SAMPLE-Rivera, Jordan'],
  ['Provider Application form', 'tests/fixtures/caqh_std_app_sample.pdf', ' SAMPLE-Molar, Casey'],
];

for (const [layout, file, name] of LAYOUTS) test(`imports a CAQH ${layout} PDF`, async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('New passcode').fill('proview passcode');
  await page.getByLabel('Confirm passcode').fill('proview passcode');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('button', { name: /CAQH PDFs/ }).click();
  await page.getByLabel('CAQH PDFs', { exact: true }).setInputFiles(file);
  const review = page.getByRole('dialog', { name: 'Review CAQH import' });
  await expect(review).not.toContainText('No readable CAQH text found');
  await expect(review).toContainText(`new provider${name}`);
  await review.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button')).not.toHaveCount(0);
});
