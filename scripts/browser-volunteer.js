const {chromium}=require('playwright');
const {createApp}=require('../backend/app');
const {makeVolunteerAppFixture}=require('../fixtures/volunteer-app');
const {PASSWORD}=require('../fixtures/write-store');
const {SESSION_REASON,TRANSACTION_REASON}=require('../backend/volunteer/repository');
const {randomBytes}=require('node:crypto');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
  const artifacts=fs.mkdtempSync(path.join(os.tmpdir(),'volunteer-browser-'));
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
  try{
    for(const viewport of [{width:1440,height:900},{width:1366,height:600},{width:390,height:640},{width:320,height:568},{width:844,height:390}]){
      const data=makeVolunteerAppFixture();
      for(let id=20;id<=41;id++)data.store.state.Services.push({service_id:id,vlid:1,service_name:`Practice service ${id}`,description:`Learning support ${id}`,category_id:1,time_credit:2,status_id:3,created_at:'2026-10-23'});
      for(let id=20;id<=40;id++)data.store.state.Service_requests.push({request_id:id,service_id:1,luid:10,request_reason:`Practice request ${id}`,request_date:'2026-10-23',status_id:3});
      const initial=await data.volunteerRepository.dashboard(11,null),originalCredits=structuredClone(data.store.state.Volunteers_libraries),originalTransactions=structuredClone(data.store.state.Transactions);
      const server=createApp({...data,repository:data.identityRepository,sessionSecret:randomBytes(32).toString('hex')}).listen(0,'127.0.0.1');await once(server,'listening');
      const base=`http://127.0.0.1:${server.address().port}`,mobile=viewport.width<600;
      const context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile}),page=await context.newPage();page.setDefaultTimeout(12000);
      const errors=[];page.on('pageerror',(error)=>errors.push(error.message));
      try{
        await page.goto(base+'/login');await page.locator('#submit:not([disabled])').waitFor();await page.fill('#username','tutor');await page.fill('#password',PASSWORD);await page.click('#submit');await page.waitForURL('**/dashboard/volunteer');await page.locator('#content[aria-busy=false]').waitFor();
        assert.match(await page.title(),/Volunteer Dashboard/);await page.getByRole('heading',{name:'Welcome back, Tutor',exact:true}).waitFor();
        assert.equal(await page.locator('#sidebar-library').textContent(),'Library One · Library Two');assert.equal(await page.locator('#scope').textContent(),'All registered libraries');
        assert.equal(await page.locator('.stat').filter({hasText:'Total Services Offered'}).locator('strong').textContent(),'26');
        async function scope(value){await page.selectOption('#workspace-library',value);await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await page.locator('#workspace-library').inputValue(),value);}
        await scope('2');assert.equal(await page.locator('#scope').textContent(),'Library Two');assert.equal(await page.locator('.stat').filter({hasText:'Total Services Offered'}).locator('strong').textContent(),'1');await scope('');
        const sidebar=page.locator('#sidebar'),toggle=page.locator('#nav-toggle');await toggle.click();await toggle.click();assert.equal(await sidebar.isVisible(),false);await toggle.click();
        assert.deepEqual(await page.locator('nav > *').evaluateAll((items)=>items.map((item)=>item.tagName==='A'?{menu:item.textContent,links:[]}:{menu:item.querySelector('summary').textContent,links:[...item.querySelectorAll('a')].map((link)=>[link.textContent,link.dataset.page])})),[
          {menu:'Dashboard',links:[]},{menu:'Services',links:[['Offer Service','offer-service'],['Manage My Services','services']]},
          {menu:'Service Requests',links:[['Manage Requests','requests']]},{menu:'Sessions',links:[['Create Group Session','create-group-session'],['Schedule Session','schedule-session'],['Manage My Sessions','sessions']]},
          {menu:'Time Credits',links:[['My Credits','credits'],['Transaction History','transactions']]},
          {menu:'My Profile',links:[['View Profile','profile'],['Edit Profile','edit-profile'],['Change Password','change-password']]},
        ]);
        assert.equal(await page.locator('nav > a').textContent(),'Dashboard');assert.equal(await page.locator('nav').getByText(/Log out|Logout/).count(),0);assert(await page.locator('.topbar #logout').isVisible());
        for(const group of await page.locator('nav details').all()){
          if(await group.getAttribute('open')!==null)await group.locator('summary').click();
          await group.locator('summary').click();assert.notEqual(await group.getAttribute('open'),null);await group.locator('summary').click();assert.equal(await group.getAttribute('open'),null);await group.locator('summary').click();
        }
        const layout=await sidebar.evaluate((node)=>{const css=getComputedStyle(node),r=node.getBoundingClientRect();return{overflow:css.overflowY,scrollbar:css.scrollbarWidth,webkit:getComputedStyle(node,'::-webkit-scrollbar').display,gutter:node.offsetWidth-node.clientWidth,horizontal:node.scrollWidth>node.clientWidth,top:r.top,header:document.querySelector('.topbar').getBoundingClientRect().bottom,bottom:r.bottom,viewport:innerHeight,scrolls:node.scrollHeight>node.clientHeight};});
        assert.equal(layout.overflow,'auto');assert.equal(layout.scrollbar,'none');assert.equal(layout.webkit,'none');assert.equal(layout.gutter,0);assert.equal(layout.horizontal,false);assert.equal(layout.top,layout.header);assert(layout.bottom<=layout.viewport+1);
        if(layout.scrolls){
          await sidebar.hover({position:{x:140,y:80}});await page.mouse.wheel(0,400);await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);
          await sidebar.evaluate((n)=>n.scrollTop=0);await sidebar.focus();await page.keyboard.press('PageDown');await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);
          if(mobile){await sidebar.evaluate((n)=>n.scrollTop=0);const cdp=await context.newCDPSession(page),box=await sidebar.boundingBox(),x=box.x+140,y=box.y+Math.min(box.height-30,350);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let step=1;step<=8;step++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-step*22}]});await page.waitForTimeout(16);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);await cdp.detach();}
        }
        await page.keyboard.press('Escape');assert.equal(await sidebar.isVisible(),false);await toggle.click();await page.locator('#nav-backdrop').click({position:{x:viewport.width-20,y:140}});assert.equal(await sidebar.isVisible(),false);
        async function navigate(group,name,hash){
          await toggle.click();const item=page.locator('nav details').filter({has:page.locator('summary').filter({hasText:new RegExp('^'+group+'$')})});
          await item.locator('summary').scrollIntoViewIfNeeded();if(await item.getAttribute('open')===null)await item.locator('summary').click();await item.getByRole('link',{name,exact:true}).click();
          await page.waitForURL('**#'+hash);await page.waitForFunction((p)=>document.querySelector('nav a[aria-current=page]')?.dataset.page===p,hash);await page.locator('#content[aria-busy=false]').waitFor();
          assert.equal(await sidebar.isVisible(),false);assert.equal(await item.getAttribute('class'),'active');assert.equal(await item.locator('a[aria-current=page]').getAttribute('data-page'),hash);
        }
        await navigate('Services','Offer Service','offer-service');assert.deepEqual(await page.locator('#edit-library_id option').allTextContents(),['Choose library','Library One','Library Two']);
        for(const [name,value]of Object.entries({service_name:'Browser educational service',description:'Educational support created in an isolated browser fixture',time_credit:'2',note:'Volunteer offering note'}))await page.fill('#edit-'+name,value);
        await page.selectOption('#edit-library_id','2');await page.selectOption('#edit-category_id','1');
        let releaseRequest,requestStarted;const started=new Promise((resolve)=>{requestStarted=resolve;});
        await page.route('**/api/volunteer/services',async(route)=>{if(route.request().method()==='POST')await new Promise((resolve)=>{releaseRequest=resolve;requestStarted();});await route.continue();});
        await page.locator('.editor-form').getByRole('button',{name:'Save',exact:true}).click();await started;assert(await page.locator('.editor-form button[type=submit]').isDisabled());
        // A synthetic second submit must also be ignored while the first is pending.
        await page.locator('.editor-form').evaluate((form)=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));releaseRequest();
        await page.waitForURL('**#services');await page.getByText('Browser educational service',{exact:true}).waitFor();await page.getByText('Service offered. It is Pending Librarian review.',{exact:true}).waitFor();
        assert.equal(await page.locator('#workspace-library').inputValue(),'2');assert.equal(data.store.state.Services.filter((s)=>s.service_name==='Browser educational service').length,1);const created=data.store.state.Services.find((s)=>s.service_name==='Browser educational service');assert.equal(created.vlid,3);assert.equal(created.status_id,3);
        await page.unroute('**/api/volunteer/services');
        for(const caption of ['Service Name','Category','Library Name','Time Credits','Date Offered','Status'])await page.getByRole('columnheader',{name:caption,exact:true}).waitFor();
        await scope('');await page.getByText('27 records · page 1 of 2',{exact:true}).waitFor();await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('27 records · page 2 of 2',{exact:true}).waitFor();
        await page.fill('#search','Mathematics');await page.fill('#status','Approved');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();
        await page.getByRole('button',{name:'View record 1',exact:true}).click();await page.locator('#record-dialog[open]').getByText('Library One',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await page.locator('tbody button').count(),1);
        await page.fill('#search','does-not-exist');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('No records match these filters.',{exact:true}).waitFor();await page.getByRole('button',{name:'Reset',exact:true}).click();await page.getByText('27 records · page 1 of 2',{exact:true}).waitFor();
        await navigate('Service Requests','Manage Requests','requests');await page.getByText('26 records · page 1 of 2',{exact:true}).waitFor();await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('26 records · page 2 of 2',{exact:true}).waitFor();await page.getByRole('button',{name:'Previous',exact:true}).click();await page.getByText('26 records · page 1 of 2',{exact:true}).waitFor();
        for(const caption of ['Request ID','Service Name','Requesting Library User','Request Reason','Request Date','Request Status','Library Name'])await page.getByRole('columnheader',{name:caption,exact:true}).waitFor();
        const ineligible=page.locator('tbody tr').filter({has:page.getByText('Unapproved service request',{exact:true})});assert.equal(await ineligible.getByRole('button',{name:'Approve',exact:true}).count(),0);
        let row=page.locator('tbody tr').filter({has:page.getByText('Owned local request',{exact:true})});await row.getByRole('button',{name:'View record 3',exact:true}).click();await page.locator('#record-dialog[open]').getByText('Preserve request note',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
        await row.getByRole('button',{name:'Approve',exact:true}).click();await page.locator('#record-dialog').getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(data.store.state.Service_requests.find((r)=>r.request_id===3).status_id,3);
        let releaseDecision,decisionStarted;const decisionReady=new Promise((resolve)=>{decisionStarted=resolve;});
        await page.route('**/api/volunteer/requests/3/approve',async(route)=>{await new Promise((resolve)=>{releaseDecision=resolve;decisionStarted();});await route.continue();});
        await row.getByRole('button',{name:'Approve',exact:true}).click();await page.locator('#record-dialog').getByRole('button',{name:'Approve',exact:true}).click();await decisionReady;assert(await page.locator('#record-dialog').getByRole('button',{name:'Approve',exact:true}).isDisabled());releaseDecision();
        await page.locator('#record-dialog').waitFor({state:'hidden'});await page.getByText('Request approved. No time credits were transferred.',{exact:true}).waitFor();
        row=page.locator('tbody tr').filter({has:page.getByText('Library Two request',{exact:true})});await row.getByRole('button',{name:'Reject',exact:true}).click();await page.locator('#record-dialog').getByRole('button',{name:'Reject',exact:true}).click();await page.locator('#record-dialog').waitFor({state:'hidden'});await page.getByText('Request rejected. No time credits were transferred.',{exact:true}).waitFor();
        assert.equal(await page.locator('.stat').filter({hasText:'Pending Requests'}).locator('strong').textContent(),String(initial.counts.pending_requests-2));assert.deepEqual(data.store.state.Volunteers_libraries,originalCredits);assert.deepEqual(data.store.state.Transactions,originalTransactions);
        await page.fill('#search','Owned local request');await page.fill('#status','Approved');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();assert.equal(await page.locator('tbody button').count(),1);
        await navigate('Sessions','Schedule Session','schedule-session');await page.getByText(SESSION_REASON,{exact:true}).waitFor();assert.equal(await page.locator('#content button,#content form').count(),0);
        await navigate('Sessions','Manage My Sessions','sessions');await page.getByText(SESSION_REASON,{exact:true}).waitFor();assert.equal(await page.locator('#content table').count(),0);assert(!(await page.locator('body').innerText()).includes('Private unlinked session'));
        await navigate('Time Credits','My Credits','credits');await page.getByText('2 records · page 1 of 1',{exact:true}).waitFor();await page.locator('tbody tr').filter({has:page.getByText('MEM004',{exact:true})}).getByText('0',{exact:true}).waitFor();await page.locator('tbody tr').filter({has:page.getByText('MEM006',{exact:true})}).getByText('12',{exact:true}).waitFor();
        await scope('2');await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();assert(!(await page.locator('#content').innerText()).includes('MEM004'));await page.getByRole('button',{name:'View record 3',exact:true}).click();await page.locator('#record-dialog[open]').getByText('MEM006',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();await scope('');
        await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);for(const table of document.querySelectorAll('.table-scroll'))table.scrollLeft=0;});await page.screenshot({path:path.join(artifacts,`credits-${viewport.width}x${viewport.height}.png`)});
        await navigate('Time Credits','Transaction History','transactions');await page.getByText(TRANSACTION_REASON,{exact:true}).waitFor();assert.equal(await page.locator('#content table').count(),0);
        await navigate('My Profile','View Profile','profile');await page.locator('#content .detail-grid > div').filter({has:page.locator('dt').getByText('Role',{exact:true})}).locator('dd').getByText('Volunteer',{exact:true}).waitFor();
        await navigate('My Profile','Edit Profile','edit-profile');await page.fill('#edit-first_name','Updated Tutor');await page.locator('.editor-form').getByRole('button',{name:'Save',exact:true}).click();await page.waitForURL('**#profile');await page.getByText('Updated Tutor',{exact:true}).waitFor();
        await navigate('My Profile','Change Password','change-password');await page.fill('#edit-current_password',PASSWORD);await page.fill('#edit-password','VolunteerChanged123');await page.fill('#edit-confirm_password','VolunteerChanged123');await page.locator('.editor-form').getByRole('button',{name:'Save',exact:true}).click();await page.waitForURL('**#profile');await page.getByText('Password changed. Other sessions will require login on their next protected request.',{exact:true}).waitFor();
        await toggle.click();await page.locator('nav > a').click();await page.waitForURL('**#dashboard');await page.waitForFunction(()=>document.querySelector('nav a[aria-current=page]')?.dataset.page==='dashboard');await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await sidebar.isVisible(),false);
        await page.getByRole('link',{name:'Offer Service',exact:true}).click();await page.waitForURL('**#offer-service');await page.locator('#content[aria-busy=false]').waitFor();await page.locator('.editor-form').getByRole('button',{name:'Cancel',exact:true}).click();await page.waitForURL('**#services');await page.locator('#content[aria-busy=false]').waitFor();
        for(const route of ['services/3','services/5','requests/6','credits/2'])assert.equal((await page.request.get(base+'/api/volunteer/'+route)).status(),404);
        assert.equal((await page.request.get(base+'/api/volunteer/services?libraryId=3')).status(),403);assert.equal((await page.request.get(base+'/api/volunteer/sessions/99')).status(),409);assert.equal((await page.request.get(base+'/api/volunteer/transactions/1')).status(),409);
        const {csrfToken}=await page.request.get(base+'/api/session').then((r)=>r.json());for(const resource of ['sessions','credits','transactions'])assert.equal((await page.request.post(base+'/api/volunteer/'+resource,{headers:{'X-CSRF-Token':csrfToken},data:{}})).status(),405);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await toggle.click();await page.locator('nav summary').filter({hasText:/^My Profile$/}).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(artifacts,`navigation-${viewport.width}x${viewport.height}.png`)});await page.keyboard.press('Escape');await page.click('#logout');await page.waitForURL('**/login');assert.deepEqual(errors,[]);
        console.log(`${viewport.width}x${viewport.height}: every Volunteer menu, library scope, service offering, request decisions, separate credits, safe unavailable sessions/history, profile/password and responsive navigation passed`);
      }finally{await context.close();server.closeAllConnections();await new Promise((resolve)=>server.close(resolve));}
    }
    console.log(`Volunteer screenshots: ${artifacts}`);
  }finally{await browser.close();}
})().catch((error)=>{console.error(error);process.exitCode=1;});
