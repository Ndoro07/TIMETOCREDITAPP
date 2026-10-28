const {chromium}=require('playwright');
const {createApp}=require('../backend/app');
const {makeLibraryUserAppFixture}=require('../fixtures/library-user-app');
const {PASSWORD}=require('../fixtures/write-store');
const {randomBytes}=require('node:crypto');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const fs=require('node:fs');

(async()=>{
  const data=makeLibraryUserAppFixture();
  const original=structuredClone(data.store.state);
  const server=createApp({...data,repository:data.identityRepository,
    sessionSecret:randomBytes(32).toString('hex')}).listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,
      headless:true,args:['--no-sandbox']});
    for(const viewport of [{width:1440,height:900},{width:390,height:740}]) {
      for(const {username,path,role} of [
        {username:'alex',path:'admin',role:'admin'},
        {username:'librarian',path:'operator',role:'operator'},
        {username:'tutor',path:'volunteer',role:'volunteer'},
        {username:'shared',path:'library-user',role:'library-user'},
      ]) {
        const context=await browser.newContext({viewport,isMobile:viewport.width<600,
          acceptDownloads:true});
        const page=await context.newPage();page.setDefaultTimeout(10000);
        const errors=[];page.on('pageerror',error=>errors.push(error.message));
        try {
          await page.goto(base+'/login');
          await page.locator('#submit:not([disabled])').waitFor();
          await page.fill('#username',username);
          await page.fill('#password',PASSWORD);
          await page.click('#submit');
          await page.waitForURL('**/dashboard/'+path);
          await page.locator('#content[aria-busy=false]').waitFor();
          const help=page.locator('#workspace-help-button');
          assert.equal(await help.isEnabled(),true);
          await help.click();
          const dialog=page.locator('#workspace-help-dialog[open]');
          await dialog.waitFor();
          assert(await dialog.locator('.workspace-help-step').count()>=3);
          await dialog.locator('.workspace-help-safety').getByText('Important credit and library rules').waitFor();
          const first=dialog.locator('.workspace-help-link').first();
          const target=await first.getAttribute('href');
          assert.match(target,/^#[a-z-]+$/);
          await first.click();
          await page.waitForURL('**'+target);
          await page.locator('#content[aria-busy=false]').waitFor();
          assert.equal(await page.locator('#workspace-help-dialog[open]').count(),0);
          await page.evaluate(()=>{location.hash='requests';});
          await page.waitForURL('**#requests');
          await page.locator('#content[aria-busy=false]').waitFor();
          const guide=page.locator('.workspace-status-guide');
          await guide.locator('summary').click();
          await guide.getByText('Approved / Awaiting Scheduled Session',{exact:true}).waitFor();
          assert(await guide.locator('.workspace-status-guide-row').count()>=3);
          const exportButton=page.locator('#content .workspace-export-button');
          await exportButton.waitFor();
          const downloadPromise=page.waitForEvent('download');
          await exportButton.click();
          const download=await downloadPromise;
          assert.equal(download.suggestedFilename(),
            'library-learning-'+role+'-requests-page-1.csv');
          const csv=fs.readFileSync(await download.path(),'utf8');
          assert(csv.startsWith('\uFEFF'));
          assert(csv.includes('\r\n'));
          if(role==='library-user')assert(!csv.includes('Private other-reader reason'));
          // Administrators, Librarians or the service owner may be authorized to see that request.
          assert(!csv.toLowerCase().includes('password'));
          assert.deepEqual(errors,[]);
          assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
          console.log(viewport.width+'px '+role+': Help, status explanations and scoped CSV passed');
        } finally { await context.close(); }
      }
    }
    assert.deepEqual(data.store.state,original,'Read-only features must not change database fixtures');
  } finally {
    if(browser)await browser.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1;});
