import { expect, test } from '@playwright/test';

// Synthetic copy of the real CAQH ProView print layout (fake values only).
const FIXTURE = process.env.PROVIEW_PDF ?? 'tests/fixtures/caqh_proview_sample.pdf';

test('imports a CAQH ProView print PDF', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('New passcode').fill('proview passcode');
  await page.getByLabel('Confirm passcode').fill('proview passcode');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  await page.locator('input[type=file][accept="application/pdf"]').setInputFiles(FIXTURE);
  const review = page.getByRole('dialog', { name: 'Review CAQH import' });
  await expect(review).not.toContainText('No readable CAQH text found');
  await expect(review).toContainText(process.env.PROVIEW_PDF ? 'new provider' : 'new provider SAMPLE-Rivera, Jordan');
  await review.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button')).not.toHaveCount(0);
});
