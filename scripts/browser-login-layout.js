const { chromium } = require('playwright');
const { createApp } = require('../backend/app');
const { fixtures, TEST_PASSWORD } = require('../fixtures/admin');
const { randomBytes } = require('node:crypto');
const { once } = require('node:events');
const assert = require('node:assert/strict');

(async () => {
  // Browser tests use in-memory fixtures only: no SQL Server records are written.
  const data=fixtures();
  const server=createApp({repository:data.identityRepository,adminRepository:data.adminRepository,sessionSecret:randomBytes(32).toString('hex')}).listen(0,'127.0.0.1');
  await once(server,'listening');
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
    for(const width of [1440,768,390,320]){
      const context=await browser.newContext({viewport:{width,height:850}});
      const page=await context.newPage();
      const errors=[];page.on('pageerror',e=>errors.push(e.message));
      try {
        await page.goto(`http://127.0.0.1:${server.address().port}/login`);
        await page.locator('#submit:not([disabled])').waitFor();
        assert.equal(await page.locator('img[src="/book.svg"]').count(),2);
        assert.equal(await page.locator('.login-header-brand img').evaluate(img=>img.naturalWidth>0),true);
        assert.equal(await page.getByRole('heading',{name:'Welcome back'}).isVisible(),true);
        assert.equal(await page.locator('#username').isVisible(),true);
        assert.equal(await page.locator('#password').isVisible(),true);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await page.locator('#password').fill('sample');
        await page.locator('#toggle-password').click();
        assert.equal(await page.locator('#password').getAttribute('type'),'text');
        await page.locator('#toggle-password').click();
        assert.equal(await page.locator('#password').getAttribute('type'),'password');
        await page.locator('#username').fill('admin-test');
        await page.locator('#password').fill(TEST_PASSWORD);
        await page.locator('#submit').click();
        await page.waitForURL('**/dashboard/admin');
        assert.deepEqual(errors,[]);
        console.log(width+'px: responsive login, logo, password toggle and authentication passed');
      } finally { await context.close(); }
    }
  } finally {
    if(browser)await browser.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
