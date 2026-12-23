import { expect, test, type Page } from '@playwright/test';

const HEAD = 'LASTNAME,FIRSTNAME,MIDNAME,BUSNAME,GENERAL,SPECIALTY,UPIN,NPI,DOB,ADDRESS,CITY,STATE,ZIP,EXCLTYPE,EXCLDATE,REINDATE,WAIVERDATE,WVRSTATE';
const leie = [HEAD, ...Array.from({ length: 80_000 }, (_, i) => `FILLER${i},ZED,,,X,Y,,0000000000,19500101,1 A ST,CITY,TX,75001,1128a1,20200101,00000000,00000000,`),
  'SAMPLE-RIVERA,ALICIA,,,X,Y,,0000000000,19790412,1 A ST,CITY,TX,75001,1128a1,20210101,00000000,00000000,'].join('\r\n');

const tab = (page: Page, name: RegExp) => page.getByRole('navigation', { name: 'Screens' }).getByRole('button', { name });

test('Today: chase a payer, check exclusions, use an out-of-state license, send a status report, all local', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (r) => { if (!/^(http:\/\/localhost:4173|blob:|data:)/.test(r.url())) outside.push(r.url()); });
  await page.goto('/');
  await page.getByLabel('New passcode').fill('test-passcode-1');
  await page.getByLabel('Confirm passcode').fill('test-passcode-1');
  await page.getByRole('button', { name: 'Set passcode' }).click();
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Load Synthetic Sample Data' }).click();
  await expect(tab(page, /Today/)).toContainText(/\d/);

  await tab(page, /Today/).click();
  const now = page.getByRole('table', { name: 'Do now' });
  await now.getByRole('button', { name: /Log follow-up for SAMPLE-Okafor.*Superior/ }).click();
  const log = page.getByRole('dialog', { name: 'Log follow-up' });
  await log.getByLabel('What happened').fill('Still in committee');
  await log.getByRole('button', { name: 'Save follow-up' }).click();
  await expect(now.getByRole('button', { name: /Log follow-up for SAMPLE-Okafor.*Superior/ })).toHaveCount(0);

  await page.getByRole('button', { name: 'Run check' }).click();
  const check = page.getByRole('dialog', { name: 'Exclusion check' });
  await check.getByLabel('Exclusion list file').setInputFiles({ name: 'UPDATED.csv', mimeType: 'text/csv', buffer: Buffer.from(leie) });
  await expect(check.getByText(/compared 80,001 rows/)).toBeVisible();
  await check.getByRole('button', { name: /Rivera.*not the same person/ }).click();
  await expect(check.getByRole('heading', { name: 'Matches to look at' })).toHaveCount(0);
  await check.getByRole('button', { name: 'Close' }).click();

  await now.getByRole('button', { name: /^Open SAMPLE-Nguyen/ }).first().click();
  await expect(page.getByRole('heading', { name: /SAMPLE-Nguyen/ })).toBeVisible();
  const card = page.getByRole('region', { name: 'Licenses by state' });
  await card.getByRole('button', { name: '+ Add license' }).click();
  await card.getByLabel('License state 1').fill('fl');
  await card.getByLabel('License number 1').fill('F777');
  await card.getByLabel('License number 1').blur();
  await expect(card.getByLabel('License state 1')).toHaveValue('FL');

  await tab(page, /Forms & Exports/).click();
  await page.getByRole('button', { name: 'Status Report', exact: true }).click();
  for (const [name, ext] of [['Download PDF', 'pdf'], ['Download Excel', 'xlsx']]) {
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name }).click()]);
    expect(file.suggestedFilename()).toMatch(new RegExp(`^status-.*\\.${ext}$`));
  }
  // The email version lands on the clipboard as a real table, plus plain text.
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.getByRole('button', { name: 'Email report' }).click();
  const mail = page.getByRole('dialog', { name: 'Email report' });
  await mail.getByLabel('Greeting name').fill('Pat');
  await mail.getByRole('button', { name: 'Copy message' }).click();
  await expect(mail.getByRole('status')).toContainText('Copied');
  const [html, text] = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read();
    return Promise.all(['text/html', 'text/plain'].map(async (t) => (await item.getType(t)).text()));
  });
  expect(html).toContain('<table');
  expect(text).toContain('Hello Pat,');
  await mail.getByRole('button', { name: /^Follow-up/ }).click();
  await expect(mail.getByRole('table')).toHaveCount(0);
  expect(outside).toEqual([]);
});
