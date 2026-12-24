import { expect, test } from '@playwright/test';
import { setUp } from './setup';

const SHOTS = process.env.SHOTS_DIR;

test('a small Windows laptop: every screen fits, also with a contrast theme', async ({ page }) => {
  // 1366 x 768 less the taskbar and the browser's own bars.
  await page.setViewportSize({ width: 1366, height: 630 });
  await page.goto('/');
  await setUp(page, 'windows laptop pass');
  await page.getByRole('button', { name: 'Load sample data' }).click();
  const tabs = page.getByRole('navigation', { name: 'Screens' }).getByRole('button');
  await expect(page.getByRole('navigation', { name: 'Provider roster' }).getByRole('button', { name: /SAMPLE-Rivera/ })).toBeVisible();
  for (let i = 0; i < await tabs.count(); i++) {
    await tabs.nth(i).click();
    await expect(tabs.nth(i)).toHaveAttribute('aria-current', 'page');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/screen-${i + 1}.png` });
  }

  // Contrast themes remove backgrounds: the open tab must still stand out.
  await page.emulateMedia({ forcedColors: 'active' });
  const background = (i: number) => tabs.nth(i).evaluate((el) => getComputedStyle(el).backgroundColor);
  await expect.poll(async () => (await background(0)) !== (await background((await tabs.count()) - 1))).toBe(true);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/contrast.png` });
});

test('the app can be installed: every icon in the manifest loads at its size', async ({ page }) => {
  await page.goto('/');
  const icons = await page.evaluate(async () => {
    const { icons } = await (await fetch('/manifest.webmanifest')).json() as { icons: Array<{ src: string; sizes: string }> };
    return Promise.all(icons.filter((i) => i.sizes !== 'any').map(async (i) => {
      const img = new Image();
      img.src = `/${i.src}`;
      await img.decode();
      return [i.sizes, `${img.naturalWidth}x${img.naturalHeight}`];
    }));
  });
  expect(icons).toEqual([['192x192', '192x192'], ['512x512', '512x512']]);
});
