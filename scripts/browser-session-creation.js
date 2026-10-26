// Synthetic fixture only: no SQL Server, migration, real account or meeting access.
const {chromium}=require('playwright');const {once}=require('node:events');const {randomBytes}=require('node:crypto');const assert=require('node:assert/strict');
const {createApp}=require('../backend/app');const {makeSessionCreationAppFixture}=require('../fixtures/session-creation-app');const {PASSWORD}=require('../fixtures/write-store');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
 try{for(const viewport of [{width:1440,height:900},{width:390,height:640}]){
  const f=makeSessionCreationAppFixture(),before=structuredClone(f.store.state),server=createApp({...f,repository:f.identityRepository,sessionSecret:randomBytes(32).toString('hex')}).listen(0,'127.0.0.1');await once(server,'listening');
  const context=await browser.newContext({viewport}),page=await context.newPage();page.setDefaultTimeout(12000);const base=`http://127.0.0.1:${server.address().port}`;
  try{
   await page.goto(base+'/login');await page.locator('#submit:not([disabled])').waitFor();await page.fill('#username','tutor');await page.fill('#password',PASSWORD);await page.click('#submit');await page.waitForURL('**/dashboard/volunteer');await page.locator('#content[aria-busy=false]').waitFor();
   await page.evaluate(()=>{location.hash='create-group-session';});await page.locator('#edit-library_id').waitFor();await page.selectOption('#edit-library_id','1');await page.selectOption('#edit-service_id','1');await page.locator('#edit-request_ids input[value="21"]').check();await page.locator('#edit-request_ids input[value="22"]').check();
   await page.getByRole('status').filter({hasText:'2 approved requests selected.'}).waitFor();
   await page.fill('#edit-session_title','Browser group creation');await page.fill('#edit-session_date','2030-01-03');await page.selectOption('#edit-start_slot_id','1');await page.selectOption('#edit-end_slot_id','3');await page.fill('#edit-platform','Example Meetings');await page.fill('#edit-join_link','https://meet.example.org/browser-group');
   assert.equal(await page.locator('#edit-request_ids input[type=checkbox]').count(),2);
   const keys=[];let count=0;
   await page.route('**/api/volunteer/sessions',async route=>{
    if(route.request().method()!=='POST')return route.continue();
    keys.push(route.request().headers()['idempotency-key']);const response=await route.fetch();count++;
    // First transaction commits, but the browser loses its response. Retry must replay.
    if(count===1){assert.equal(response.status(),201);return route.abort('failed');}
    assert.equal(response.status(),200);return route.fulfill({response});
   });
   await page.getByRole('button',{name:'Create Session',exact:true}).click();await page.locator('.form-error').filter({hasText:/could not be confirmed/}).waitFor();
   assert.equal(f.store.state.Online_sessions.length,before.Online_sessions.length+1);
   await page.getByRole('button',{name:'Create Session',exact:true}).click();await page.locator('.session-plan-result').filter({hasText:'already saved'}).waitFor();
   assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);assert.match(keys[0],/^[0-9a-f-]{36}$/);
   assert.equal(await page.getByRole('button',{name:'Create Session',exact:true}).count(),0);
   assert.equal(f.store.state.Online_sessions.length,before.Online_sessions.length+1);const saved=f.store.state.Online_sessions.at(-1);assert.equal(f.store.state.Session_participants.filter(r=>r.session_id===saved.session_id).length,2);
   await page.getByRole('button',{name:'View My Sessions',exact:true}).click();await page.waitForURL('**#sessions');await page.locator('#content[aria-busy=false]').waitFor();assert.match(await page.locator('tbody').textContent(),/Browser group creation/);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   f.observed.clock=new Date('2030-01-03T09:00:00Z');
   for(const username of ['shared','other-reader']){
    await page.click('#logout');await page.waitForURL('**/login');await page.locator('#submit:not([disabled])').waitFor();await page.fill('#username',username);await page.fill('#password',PASSWORD);await page.click('#submit');await page.waitForURL('**/dashboard/library-user');await page.locator('#content[aria-busy=false]').waitFor();
    await page.evaluate(()=>{location.hash='my-sessions';});await page.locator('#content[aria-busy=false]').waitFor();await page.getByText('Browser group creation',{exact:true}).waitFor();
    const sharedLink=page.locator('tbody tr').filter({hasText:'Browser group creation'}).getByRole('link',{name:'Join Session',exact:true});await sharedLink.waitFor();
    const joined=await context.request.get(base+await sharedLink.getAttribute('href'),{maxRedirects:0});assert.equal(joined.status(),302);assert.equal(joined.headers().location,'https://meet.example.org/browser-group');
   }
   assert.deepEqual(f.store.state.Transactions,before.Transactions);assert.deepEqual(f.store.state.Libraryusers_libraries,before.Libraryusers_libraries);
   console.log(`Passed group creation, uncertain-response retry, one session/two links and My Sessions at ${viewport.width}x${viewport.height}`);
  }finally{await context.close();await new Promise(resolve=>{server.closeAllConnections();server.close(resolve);});}
 }}finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
