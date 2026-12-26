import { expect, type Page } from '@playwright/test';

/** First run: username, passcode, and the recovery code saved. Ends in the workspace. Gives back the code. */
export async function setUp(page: Page, passcode: string, username = 'Test User'): Promise<string> {
  await page.getByLabel('Username').fill(username);
  await page.getByLabel('New passcode').fill(passcode);
  await page.getByLabel('Confirm passcode').fill(passcode);
  await page.getByLabel('I agree to the terms and privacy page').check();
  await page.getByRole('button', { name: 'Set passcode' }).click();
  const code = (await page.getByTestId('copy-recovery code').textContent())!;
  await page.getByLabel('I saved my recovery code').check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('workspace')).toBeVisible();
  return code;
}
