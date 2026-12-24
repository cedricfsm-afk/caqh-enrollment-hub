import { defineConfig, devices } from '@playwright/test';

// Chrome/Chromium and Edge (the supported browsers). CHROME_PATH lets a machine without Playwright's bundled
// Chromium use an installed Chrome. BROWSER_CHANNEL (chrome, msedge) runs the real installed browser; CI does on Windows.
export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  use: {
    baseURL: 'http://localhost:4173',
    ...devices['Desktop Chrome'],
    channel: process.env.BROWSER_CHANNEL || undefined,
    viewport: { width: 1440, height: 900 },
    launchOptions: process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {},
  },
  webServer: {
    command: 'npm run build && npm run preview',
    url: 'http://localhost:4173',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
