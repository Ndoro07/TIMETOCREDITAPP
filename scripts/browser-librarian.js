const {chromium}=require('playwright');
const {createApp}=require('../backend/app');
const {makeOperatorAppFixture}=require('../fixtures/operator-app');
const {PASSWORD}=require('../fixtures/write-store');
const {UNAVAILABLE}=require('../backend/operator/repository');
const {randomBytes}=require('node:crypto');
const {once}=require('node:events');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
  const artifacts=fs.mkdtempSync(path.join(os.tmpdir(),'librarian-browser-'));
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
  try{
    for(const viewport of [{width:1440,height:900},{width:1366,height:600},{width:390,height:640},{width:320,height:568},{width:844,height:390}]){
      const data=makeOperatorAppFixture();
      for(let id=4;id<=27;id++)data.store.state.Services.push({service_id:id,vlid:1,service_name:`Learning ${id}`,description:`Educational support ${id}`,category_id:1,time_credit:2,status_id:id===4?3:4,created_at:'2026-10-22'});
      for(let id=20;id<=40;id++){
        data.store.state.Persons.push({...data.store.state.Persons.find((p)=>p.person_id===10),person_id:id,first_name:'Reader '+id,username:'reader'+id,email:`reader${id}@example.invalid`});
        data.store.state.Library_users.push({luid:id,person_id:id});
        data.store.state.Libraryusers_libraries.push({llid:id,luid:id,library_id:1,membership_no:'MEM'+id,credit_balance:2});
      }
      const server=createApp({...data,repository:data.identityRepository,sessionSecret:randomBytes(32).toString('hex')}).listen(0,'127.0.0.1');await once(server,'listening');
      const base=`http://127.0.0.1:${server.address().port}`;
      const mobile=viewport.width<600,context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile}),page=await context.newPage();page.setDefaultTimeout(12000);
      const errors=[];page.on('pageerror',(error)=>errors.push(error.message));
      try{
        await page.goto(base+'/login');await page.locator('#submit:not([disabled])').waitFor();await page.fill('#username','librarian');await page.fill('#password',PASSWORD);await page.click('#submit');await page.waitForURL('**/dashboard/operator');await page.locator('#content[aria-busy=false]').waitFor();
        const sidebar=page.locator('#sidebar'),toggle=page.locator('#nav-toggle');
        assert.match(await page.title(),/Librarian Dashboard/);assert.match(await page.locator('#page-title').innerText(),/Welcome back, Librarian/);
        assert.equal((await page.request.get(base+'/api/session').then((r)=>r.json())).user.role,'Operator');
        await toggle.click();await toggle.click();assert.equal(await sidebar.isVisible(),false);await toggle.click();
        assert.deepEqual(await page.locator('nav > *').evaluateAll((items)=>items.map((item)=>item.tagName==='A'?{menu:item.textContent,links:[]}:{menu:item.querySelector('summary').textContent,links:[...item.querySelectorAll('a')].map((link)=>[link.textContent,link.dataset.page])})),[
          {menu:'Dashboard',links:[]},
          {menu:'Services',links:[['Manage Services','services']]},
          {menu:'Service Requests',links:[['View Requests','requests']]},
          {menu:'Sessions',links:[['Monitor Sessions','sessions']]},
          {menu:'Transactions',links:[['Process Transactions','process-transactions'],['View','transactions']]},
          {menu:'Reports',links:[['Library Reports','reports']]},
          {menu:'Profile',links:[['View Profile','profile']]},
        ]);
        const dashboard=page.locator('nav > a');assert.equal(await dashboard.textContent(),'Dashboard');assert.equal(await dashboard.locator('summary').count(),0);
        assert.equal(await page.locator('nav').getByText(/Logout|Log out/).count(),0);assert(await page.locator('.topbar #logout').isVisible());
        for(const group of await page.locator('nav details').all()){
          if(await group.getAttribute('open')!==null)await group.locator('summary').click();
          await group.locator('summary').click();assert.notEqual(await group.getAttribute('open'),null);
          await group.locator('summary').click();assert.equal(await group.getAttribute('open'),null);
          await group.locator('summary').click();
        }
        const layout=await sidebar.evaluate((node)=>{const css=getComputedStyle(node),r=node.getBoundingClientRect();return{overflow:css.overflowY,width:css.scrollbarWidth,webkit:getComputedStyle(node,'::-webkit-scrollbar').display,gutter:node.offsetWidth-node.clientWidth,horizontal:node.scrollWidth>node.clientWidth,top:r.top,header:document.querySelector('.topbar').getBoundingClientRect().bottom,bottom:r.bottom,viewport:innerHeight,scrolls:node.scrollHeight>node.clientHeight};});
        assert.equal(layout.overflow,'auto');assert.equal(layout.width,'none');assert.equal(layout.webkit,'none');assert.equal(layout.gutter,0);assert.equal(layout.horizontal,false);assert.equal(layout.top,layout.header);assert(layout.bottom<=layout.viewport+1);
        if(layout.scrolls){
          await sidebar.hover({position:{x:140,y:80}});await page.mouse.wheel(0,400);await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);
          await sidebar.evaluate((n)=>n.scrollTop=0);await sidebar.focus();await page.keyboard.press('PageDown');await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);
          if(mobile){await sidebar.evaluate((n)=>n.scrollTop=0);const cdp=await context.newCDPSession(page),box=await sidebar.boundingBox(),x=box.x+140,y=box.y+Math.min(box.height-30,350);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let step=1;step<=8;step++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-step*22}]});await page.waitForTimeout(16);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);await cdp.detach();}
        }
        await page.keyboard.press('Escape');assert.equal(await sidebar.isVisible(),false);await toggle.click();await page.locator('#nav-backdrop').click({position:{x:viewport.width-20,y:150}});assert.equal(await sidebar.isVisible(),false);
        async function navigate(group,name,hash){
          await toggle.click();const item=page.locator('nav details').filter({has:page.locator('summary').filter({hasText:new RegExp('^'+group+'$')})});
          await item.locator('summary').scrollIntoViewIfNeeded();if(await item.getAttribute('open')===null)await item.locator('summary').click();
          await item.getByRole('link',{name,exact:true}).click();await page.waitForURL('**#'+hash);await page.waitForFunction((p)=>document.querySelector('nav a[aria-current=page]')?.dataset.page===p,hash);await page.locator('#content[aria-busy=false]').waitFor();
          assert.equal(await sidebar.isVisible(),false);assert.equal(await item.getAttribute('class'),'active');assert.equal(await item.locator('a[aria-current=page]').getAttribute('data-page'),hash);
          assert(!/\bOperator\b/i.test(await page.locator('body').innerText()));
        }
        await navigate('Services','Manage Services','services');
        assert.equal(await page.locator('tbody tr').count(),20);
        await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('26 records · page 2 of 2',{exact:true}).waitFor();
        await page.fill('#search','Reading');await page.fill('#status','Pending');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();
        await page.getByRole('button',{name:'View record 2',exact:true}).click();await page.locator('#record-dialog[open]').getByText('Reading support',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
        await page.locator('tbody').getByRole('button',{name:'Approve',exact:true}).click();await page.locator('#record-dialog').getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(data.store.state.Services.find((s)=>s.service_id===2).status_id,3);
        let releaseRequest,startedRequest;const started=new Promise((resolve)=>{startedRequest=resolve;});
        await page.route('**/api/operator/services/2/approve',async(route)=>{await new Promise((resolve)=>{releaseRequest=resolve;startedRequest();});await route.continue();});
        await page.locator('tbody').getByRole('button',{name:'Approve',exact:true}).click();await page.locator('#record-dialog').getByRole('button',{name:'Approve',exact:true}).click();await started;
        assert(await page.locator('#record-dialog').getByRole('button',{name:'Approve',exact:true}).isDisabled());releaseRequest();await page.locator('#record-dialog').waitFor({state:'hidden'});await page.getByText('Service approved.',{exact:true}).waitFor();assert.equal(data.store.state.Services.find((s)=>s.service_id===2).status_id,4);
        await page.getByRole('button',{name:'Reset',exact:true}).click();await page.locator('tbody tr').filter({has:page.getByText('Learning 4',{exact:true})}).getByRole('button',{name:'Reject',exact:true}).click();await page.locator('#record-dialog').getByRole('button',{name:'Reject',exact:true}).click();await page.locator('#record-dialog').waitFor({state:'hidden'});await page.getByText('Service rejected.',{exact:true}).waitFor();assert.equal(data.store.state.Services.find((s)=>s.service_id===4).status_id,5);
        assert.equal(await page.locator('.stat').filter({hasText:'Pending Services'}).locator('strong').textContent(),'0');
        await navigate('Service Requests','View Requests','requests');await page.locator('tbody').getByText('Revision support',{exact:true}).waitFor();await page.getByRole('button',{name:'View record 1',exact:true}).click();await page.locator('#record-dialog[open]').getByText('Tutor Example',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();assert.equal(await page.locator('tbody button').count(),1);
        await page.evaluate(()=>{location.hash='members';});await page.waitForURL('**#members');await page.locator('#content[aria-busy=false]').waitFor();
        for(const heading of ['Membership Number','First Name','Last Name','Username','Email','Phone Number','Library Name','Current Time-Credit Balance'])await page.getByRole('columnheader',{name:heading,exact:true}).waitFor();
        assert.equal(await page.locator('tbody tr').count(),20);await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('22 records · page 2 of 2',{exact:true}).waitFor();
        await page.fill('#search','shared');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();assert.equal(await page.locator('tbody button').count(),1);
        await page.getByRole('button',{name:'View record 1',exact:true}).click();const detail=page.locator('#record-dialog[open]');await detail.getByText('MEM001',{exact:true}).waitFor();assert(!(await detail.textContent()).includes('MEM002'));assert(!(await detail.textContent()).includes('Library Two'));await detail.getByText('0',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
        await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);for(const table of document.querySelectorAll('.table-scroll'))table.scrollLeft=0;});
        await page.screenshot({path:path.join(artifacts,`members-${viewport.width}x${viewport.height}.png`)});
        await navigate('Sessions','Monitor Sessions','sessions');await page.getByText(UNAVAILABLE,{exact:true}).waitFor();assert.equal(await page.locator('#content table').count(),0);assert(!(await page.locator('body').innerText()).includes('Private unlinked session'));
        await navigate('Transactions','Process Transactions','process-transactions');
        await page.getByText('Transaction processing is not enabled yet. No credits will be awarded, deducted, or modified from this page.',{exact:true}).waitFor();
        await navigate('Transactions','View','transactions');
        await page.getByRole('heading',{name:'View Transactions',exact:true}).waitFor();
        assert.equal((await page.request.get(base+'/api/operator/transactions')).status(),200);
        assert.equal((await page.request.get(base+'/api/operator/transactions?libraryId=2')).status(),403);
        await navigate('Reports','Library Reports','reports');await page.getByRole('heading',{name:'Services by status',exact:true}).waitFor();await page.selectOption('#report-section','pendingApprovals');await page.getByRole('heading',{name:'Pending approvals',exact:true}).waitFor();
        const downloadPromise=page.waitForEvent('download');await page.getByRole('link',{name:'Export CSV',exact:true}).click();const download=await downloadPromise;assert.match(download.suggestedFilename(),/reports.csv/);
        await navigate('Profile','View Profile','profile');await page.locator('#content .detail-grid > div').filter({has:page.locator('dt').getByText('Role',{exact:true})}).locator('dd').getByText('Librarian',{exact:true}).waitFor();await page.getByRole('link',{name:'Edit profile',exact:true}).click();await page.waitForURL('**#edit-profile');await page.locator('#content[aria-busy=false]').waitFor();await page.fill('#edit-first_name','Updated Librarian');await page.locator('.editor-form').getByRole('button',{name:'Save',exact:true}).click();await page.waitForURL('**#profile');await page.getByText('Updated Librarian',{exact:true}).waitFor();
        await page.getByRole('link',{name:'Change password',exact:true}).click();await page.waitForURL('**#change-password');await page.locator('#content[aria-busy=false]').waitFor();await page.fill('#edit-current_password',PASSWORD);await page.fill('#edit-password','LibrarianChanged123');await page.fill('#edit-confirm_password','LibrarianChanged123');await page.locator('.editor-form').getByRole('button',{name:'Save',exact:true}).click();await page.waitForURL('**#profile');await page.getByText('Password changed. Other sessions will require login on their next protected request.',{exact:true}).waitFor();
        await toggle.click();await page.locator('nav > a').click();await page.waitForURL('**#dashboard');await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await sidebar.isVisible(),false);
        const card=page.locator('.stat').filter({hasText:'Total Library Members'});assert.equal(await card.locator('strong').textContent(),'22');await card.click();await page.waitForURL('**#members');await page.locator('#content[aria-busy=false]').waitFor();
        await page.evaluate(()=>{location.hash='volunteers';});await page.waitForURL('**#volunteers');await page.locator('#content[aria-busy=false]').waitFor();await page.locator('tbody').getByText('MEM004',{exact:true}).waitFor();await page.getByRole('button',{name:'View record 1',exact:true}).click();await page.locator('#record-dialog[open]').getByText('Library One',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
        for(const route of ['members/2','services/3','requests/2','volunteers/2'])assert.equal((await page.request.get(base+'/api/operator/'+route)).status(),404);
        assert.equal((await page.request.get(base+'/api/operator/sessions?libraryId=2')).status(),403);assert.equal((await page.request.get(base+'/api/operator/sessions/99')).status(),409);
        const {csrfToken}=await page.request.get(base+'/api/session').then((r)=>r.json());
        for(const resource of ['members','requests','sessions','volunteers'])assert.equal((await page.request.delete(base+'/api/operator/'+resource+'/1',{headers:{'X-CSRF-Token':csrfToken}})).status(),405);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
        await toggle.click();await page.locator('nav summary').filter({hasText:/^Sessions$/}).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(artifacts,`navigation-${viewport.width}x${viewport.height}.png`)});await page.keyboard.press('Escape');
        assert(!/\bOperator\b/i.test(await page.locator('body').innerText()));await page.click('#logout');await page.waitForURL('**/login');assert.deepEqual(errors,[]);
        console.log(`${viewport.width}x${viewport.height}: all Librarian menus, service decisions, local memberships, sessions unavailable, reports, profile, password and responsive navigation passed`);
      }finally{await context.close();server.closeAllConnections();await new Promise((resolve)=>server.close(resolve));}
    }
    console.log(`Librarian screenshots: ${artifacts}`);
  }finally{await browser.close();}
})().catch((error)=>{console.error(error);process.exitCode=1;});
