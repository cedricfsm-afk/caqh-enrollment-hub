import { expect, test } from '@playwright/test';
import { setUp } from './setup';

test('jump buttons bring a far section into view, below the pinned header', async ({ page }) => {
  await page.goto('/');
  await setUp(page, 'jump test pass');
  await page.getByRole('button', { name: 'Load sample data' }).click();

  const details = page.getByRole('region', { name: 'Provider details' });
  const docs = details.getByRole('region', { name: 'Provider documents' });
  await expect(docs).not.toBeInViewport();
  await details.getByRole('button', { name: 'Documents & checks' }).click();
  await details.getByRole('button', { name: 'Go to Documents' }).click();
  await expect(docs).toBeInViewport();
  await expect(docs).toBeFocused();
  const head = details.locator('.jump-head');
  await expect.poll(async () => (await docs.boundingBox())!.y - (await head.boundingBox())!.y - (await head.boundingBox())!.height).toBeGreaterThanOrEqual(0);
  await expect(head).toBeInViewport({ ratio: 0.99 });

  // The facility editor groups its boxes and keeps Save in view.
  await page.getByRole('button', { name: 'Edit location' }).click();
  const editor = page.getByRole('dialog', { name: 'Edit location' });
  await editor.getByRole('button', { name: 'Go to Schedule' }).click();
  await expect(editor.getByRole('group', { name: 'Location schedule' })).toBeInViewport();
  await expect(editor.getByRole('button', { name: 'Save location' })).toBeInViewport({ ratio: 0.99 });
});
