const { chromium } = require('playwright');
const { createApp } = require('../backend/app');
const { fixtures, TEST_PASSWORD } = require('../fixtures/admin');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const artifacts = fs.mkdtempSync(path.join(os.tmpdir(), 'timetocredit-browser-'));
(async () => {
  const data = fixtures();
  const server = createApp({ repository: data.identityRepository, adminRepository: data.adminRepository, sessionSecret: randomBytes(32).toString('hex') }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  let browser;
  try {
    browser = await chromium.launch({ executablePath: process.env.BROWSER_EXECUTABLE || undefined, headless: true, args: ['--no-sandbox'] });
    for (const width of [1440, 390]) {
      const context = await browser.newContext({ viewport: { width, height: 1000 } });
      const page = await context.newPage(); page.setDefaultTimeout(8000);
      const errors = []; page.on('pageerror', (error) => errors.push(error.message));
      await page.goto(`http://127.0.0.1:${server.address().port}/login`);
      await page.locator('#submit:not([disabled])').waitFor();
      await page.fill('#username','admin-test'); await page.fill('#password',TEST_PASSWORD); await page.click('#submit');
      await page.waitForURL('**/dashboard/admin'); await page.locator('#content[aria-busy=false]').waitFor();
      assert.equal(await page.locator('#sidebar').isVisible(),false);
      assert.equal(await page.locator('.stat').count(),7);
      await page.screenshot({ path: path.join(artifacts, `admin-${width}.png`), fullPage: true });
      await page.click('#nav-toggle'); assert.equal(await page.locator('#sidebar').isVisible(),true);
      await page.click('#nav-toggle'); assert.equal(await page.locator('#sidebar').isVisible(),false);
      await page.click('#nav-toggle'); await page.keyboard.press('Escape'); assert.equal(await page.locator('#sidebar').isVisible(),false);
      await page.click('#nav-toggle'); await page.locator('#nav-backdrop').click({ position: { x: width - 40, y: 200 } });
      assert.equal(await page.locator('#sidebar').isVisible(),false);
      await page.click('#nav-toggle');
      await page.locator('.topbar').click({ position: { x: width - 120, y: 3 } });
      assert.equal(await page.locator('#sidebar').isVisible(), false);
      async function navigate(group, name, hash) {
        await page.click('#nav-toggle');
        const details = page.locator('nav details').filter({ has: page.locator('summary').filter({ hasText: group }) });
        if (!(await details.getAttribute('open') !== null)) await details.locator('summary').click();
        await details.getByRole('link', { name, exact: true }).click();
        await page.waitForURL(`**#${hash}`);
        await page.waitForFunction((current) => document.querySelector('nav a[aria-current=page]')?.dataset.page === current, hash);
        await page.locator('#content[aria-busy=false]').waitFor();
        assert.equal(await page.locator('#sidebar').isVisible(), false);
        assert.equal(await details.getByRole('link', { name, exact: true, includeHidden: true }).getAttribute('aria-current'),'page');
      }
      await navigate('Users','Manage Users','users');
      assert.equal(await page.locator('tbody tr').count(),1);
      await page.fill('#search','preserved draft'); await page.click('#nav-toggle'); await page.keyboard.press('Escape');
      assert.equal(await page.inputValue('#search'),'preserved draft');
      await page.fill('#search','unmatched'); await page.getByRole('button',{ name:'Search', exact:true }).click();
      await page.getByText('No records match these filters.', { exact:true }).waitFor();
      await page.getByRole('button',{ name:'Reset',exact:true }).click(); await page.locator('tbody tr').waitFor();
      await page.getByRole('button',{ name:'View record 10',exact:true }).click(); await page.locator('#record-dialog[open]').waitFor();
      await page.getByText('This person belongs to multiple libraries.', { exact:false }).waitFor();
      await page.getByRole('button',{ name:'Close',exact:true }).click();
      await navigate('Cities & Locations','View Cities','cities');
      assert.equal(await page.locator('tbody tr').count(),20);
      await page.getByRole('button',{ name:'Next',exact:true }).click(); await page.getByText('25 records · page 2 of 2', { exact:true }).waitFor();
      await page.getByRole('button',{ name:'Previous',exact:true }).click(); await page.getByText('25 records · page 1 of 2', { exact:true }).waitFor();
      for (const [group,name,hash] of [['Libraries','View Library','library'],['Cities & Locations','View Locations','locations'],['Service Categories','View Categories','categories'],['Services','View Services','services'],['Services','View Service Requests','requests'],['Online Sessions','View Sessions','sessions'],['Time Credits','View Credit Balances','balances'],['Time Credits','View Transactions','transactions'],['My Profile','View Profile','profile']]) await navigate(group,name,hash);
      await navigate('Reports','Library Reports','reports');
      await page.selectOption('#report-section','creditBalances');
      assert.equal(await page.locator('[data-report]:visible').count(),1);
      const downloadPromise = page.waitForEvent('download'); await page.getByRole('link',{ name:'Export CSV',exact:true }).click();
      const download = await downloadPromise; assert.equal(download.suggestedFilename(),'library-reports.csv');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth),false);
      await page.click('#logout'); await page.waitForURL('**/login');
      assert.deepEqual(errors,[]); await context.close();
      console.log(`${width}px: navigation, auto-close, Escape/outside, tables, search/reset, details, pagination, all views, report filtering/CSV and logout passed`);
    }
  } finally {
    if (browser) await browser.close(); server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
  }
  console.log(`Browser screenshots: ${artifacts}`);
})().catch((error) => { console.error(error); process.exitCode = 1; });
