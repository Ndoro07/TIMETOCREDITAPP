// Browser fixtures intentionally test the default-denied session writers.
// These flags apply only to this test process: do not inherit the developer's
// local .env feature switches or connect to the real SQL Server for writes.
for(const name of [
  'SESSION_CREATION_MODE',
  'SESSION_COMPLETION_MODE',
  'SESSION_ACCOUNTING_MODE'
])process.env[name]='test-disabled';

const {chromium}=require('playwright');const {once}=require('node:events');const {randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {makeSessionAppFixture}=require('../fixtures/session-app');const {createApp}=require('../backend/app');const {PASSWORD}=require('../fixtures/write-store');
(async()=>{
  const artifacts=fs.mkdtempSync(path.join(os.tmpdir(),'session-browser-'));
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
  let checks=0;
  try{
    for(const viewport of [{width:1440,height:900},{width:390,height:640}])for(const [username,role,route,menu,submenu,title]of [
      ['alex','Admin','admin','Session','Monitor Sessions','Monitor Sessions'],
      ['librarian','Librarian','operator','Sessions','Monitor Sessions','Monitor Sessions'],
      ['tutor','Volunteer','volunteer','Sessions','Manage My Sessions','Manage My Sessions'],
      ['shared','Library User','library-user','Sessions','Available Sessions','Available Sessions'],
    ]){
      const f=makeSessionAppFixture(),before=structuredClone(f.store.state);
      const server=createApp({...f,repository:f.identityRepository,sessionSecret:randomBytes(32).toString('hex')}).listen(0,'127.0.0.1');await once(server,'listening');
      const base=`http://127.0.0.1:${server.address().port}`,context=await browser.newContext({viewport,isMobile:viewport.width<600,hasTouch:viewport.width<600}),page=await context.newPage();page.setDefaultTimeout(12000);
      const errors=[];page.on('pageerror',error=>errors.push(error.message));
      try{
        await page.goto(base+'/login');await page.locator('#submit:not([disabled])').waitFor();await page.fill('#username',username);await page.fill('#password',PASSWORD);await page.click('#submit');await page.waitForURL('**/dashboard/'+route);await page.locator('#content[aria-busy=false]').waitFor();
        async function navigate(group,name,hash){
          await page.locator('#nav-toggle').click();const item=page.locator('nav details').filter({has:page.locator('summary').filter({hasText:new RegExp('^'+group+'$')})});
          if(await item.getAttribute('open')===null)await item.locator('summary').click();await item.getByRole('link',{name,exact:true}).click();
          await page.waitForURL('**#'+hash);await page.waitForFunction(p=>document.querySelector('nav a[aria-current=page]')?.dataset.page===p,hash);await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await page.locator('#sidebar').isVisible(),false);
        }
        await navigate(menu,submenu,'sessions');assert.equal(await page.locator('#page-title').textContent(),title);
        const data=page.locator('#content table');await data.waitFor();assert.match(await data.textContent(),/Group mathematics/);assert(!/Private unlinked session/.test(await data.textContent()));
        await page.fill('#search','Group mathematics');await page.fill('#filter-dateFrom','2030-01-02');await page.fill('#filter-dateTo','2030-01-02');await page.getByRole('button',{name:'Search',exact:true}).click();await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await page.locator('tbody tr').count(),1);
        await page.locator('tbody tr').filter({hasText:'Group mathematics'}).locator('button').first().click();await page.locator('#record-dialog[open]').waitFor();assert.match(await page.locator('#record-details').textContent(),/not verified attendance/);
        if(role==='Library User'){
          const sessionRow=page.locator('tbody tr').filter({hasText:'Group mathematics'});
          // Regression: the Library User actions wrapper must actually be
          // attached to the <td>, not left as a detached DOM element.
          const actionsCell=sessionRow.locator('td.row-actions');
          await actionsCell.locator('.library-user-record-actions').waitFor();
          await actionsCell.getByRole('button',{name:/View details for /}).waitFor();
          const listedJoin=actionsCell.getByRole('link',{name:/Join session:/});
          await listedJoin.waitFor();
          const link=page.locator('#record-details').getByRole('link',{name:/Join session:/});await link.waitFor();assert.match(await link.getAttribute('href'),/^\/api\/library-user\/sessions\/1\/join/);
          const response=await context.request.get(base+'/api/library-user/sessions/1/join',{maxRedirects:0});assert.equal(response.status(),302);assert.equal(response.headers().location,'https://meet.example.org/session-1');
          assert.equal((await context.request.get(base+'/api/library-user/sessions/3/join',{maxRedirects:0})).status(),404);
        }else if(role!=='Volunteer')assert.equal(await page.locator('#record-details a').count(),0);
        await page.locator('#close-dialog').click();
        if(role==='Library User'){
          // Completed sessions still have View and an explicit closed status,
          // never an exposed meeting URL or active join link.
          const completed=f.store.state.Online_sessions.find(s=>s.session_id===1);
          completed.status_id=6;
          await page.getByRole('button',{name:'Search',exact:true}).click();
          await page.locator('#content[aria-busy=false]').waitFor();
          const closedRow=page.locator('tbody tr').filter({hasText:'Group mathematics'});
          await closedRow.getByText('Completed — cannot join').waitFor();
          assert.equal(await closedRow.getByRole('link',{name:/Join session:/}).count(),0);
          await closedRow.getByRole('button',{name:/View details for /}).waitFor();
          completed.status_id=1;
        }
        if(role==='Volunteer'){
          await navigate('Sessions','Schedule Session','schedule-session');assert.match(await page.locator('#content').textContent(),/no session will be saved/i);
          await page.selectOption('#edit-library_id','1');await page.selectOption('#edit-service_id','1');await page.locator('#edit-request_ids input[value="21"]').check();await page.locator('#edit-request_ids input[value="22"]').check();
          await page.fill('#edit-session_title','Browser proposed group');await page.fill('#edit-session_date','2030-01-03');await page.selectOption('#edit-start_slot_id','1');await page.selectOption('#edit-end_slot_id','3');await page.fill('#edit-platform','Example Meetings');await page.fill('#edit-join_link','https://meet.example.org/proposal');
          await page.getByRole('button',{name:'Validate Session Plan',exact:true}).click();await page.locator('.session-plan-result').waitFor();
          const previewText=await page.locator('.session-plan-result').textContent();
          assert.match(previewText,/No session was created/);
          assert.match(previewText,/Other Reader/);assert.match(previewText,/Shared/);
          assert.match(previewText,/Preview only/);
          // A concurrent change to an existing linked session invalidates the preview.
          f.store.state.Online_sessions.find(s=>s.session_id===1).session_date='2030-01-03';
          await page.getByRole('button',{name:'Validate Session Plan',exact:true}).click();
          await page.getByRole('alert').filter({hasText:/overlapping linked session/}).waitFor();
          f.store.state.Online_sessions.find(s=>s.session_id===1).session_date='2030-01-02';
          await page.getByRole('button',{name:'Validate Session Plan',exact:true}).click();
          await page.locator('.session-plan-result').waitFor();
          await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(artifacts,`planner-${viewport.width}.png`),fullPage:true});
          await page.selectOption('#edit-end_slot_id','1');await page.getByRole('button',{name:'Validate Session Plan',exact:true}).click();await page.getByRole('alert').filter({hasText:/end time after start time/}).waitFor();
          await page.getByRole('button',{name:'Cancel',exact:true}).click();await page.waitForURL('**#sessions');await page.locator('#content[aria-busy=false]').waitFor();
        }
        await page.locator('#nav-toggle').click();const layout=await page.locator('#sidebar').evaluate(n=>({overflow:getComputedStyle(n).overflowY,scrollbar:getComputedStyle(n).scrollbarWidth,gutter:n.offsetWidth-n.clientWidth,top:n.getBoundingClientRect().top,header:document.querySelector('.topbar').getBoundingClientRect().bottom}));
        assert.equal(layout.overflow,'auto');assert.equal(layout.scrollbar,role==='Library User'?'none':'thin');assert(layout.gutter<=8);assert.equal(layout.top,layout.header);
        await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(artifacts,`${route}-${viewport.width}.png`)});await page.keyboard.press('Escape');assert.equal(await page.locator('#sidebar').isVisible(),false);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.equal(await page.locator('.topbar #logout').isVisible(),true);
        assert.deepEqual(f.store.state,before);assert.deepEqual(errors,[]);checks++;console.log(`Passed ${role} sessions ${viewport.width}x${viewport.height}`);
      }finally{await context.close();await new Promise(resolve=>{server.closeAllConnections();server.close(resolve);});}
    }
    console.log(`${checks} session browser cases passed. Screenshots: ${artifacts}`);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
