const {chromium}=require('playwright');const {createApp}=require('../backend/app');
const {makeLibraryUserAppFixture}=require('../fixtures/library-user-app');const {PASSWORD}=require('../fixtures/write-store');
const {SESSION_REASON,JOINED_REASON,TRANSACTION_REASON}=require('../backend/library-user/repository');
const {randomBytes}=require('node:crypto');const {once}=require('node:events');const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
  const artifacts=fs.mkdtempSync(path.join(os.tmpdir(),'library-user-browser-'));
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
  try{
    for(const viewport of [{width:1440,height:900},{width:1366,height:600},{width:390,height:640},{width:320,height:568},{width:844,height:390}]){
      const data=makeLibraryUserAppFixture();
      for(let id=20;id<=41;id++)data.store.state.Services.push({service_id:id,vlid:1,service_name:`Approved learning ${id}`,description:`Educational support ${id}`,category_id:1,time_credit:2,status_id:4});
      for(let id=20;id<=40;id++)data.store.state.Service_requests.push({request_id:id,service_id:1,luid:10,request_reason:`Practice request ${id}`,request_date:'2026-10-23',status_id:3});
      const originalCredits=structuredClone(data.store.state.Libraryusers_libraries),originalVolunteerCredits=structuredClone(data.store.state.Volunteers_libraries),originalTransactions=structuredClone(data.store.state.Transactions),requestCount=data.store.state.Service_requests.length;
      const server=createApp({...data,repository:data.identityRepository,sessionSecret:randomBytes(32).toString('hex')}).listen(0,'127.0.0.1');await once(server,'listening');
      const base=`http://127.0.0.1:${server.address().port}`,mobile=viewport.width<600;
      const context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile}),page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',(error)=>errors.push(error.message));
      try{
        await page.goto(base+'/login');await page.locator('#submit:not([disabled])').waitFor();await page.fill('#username','shared');await page.fill('#password',PASSWORD);await page.click('#submit');await page.waitForURL('**/dashboard/library-user');await page.locator('#content[aria-busy=false]').waitFor();
        assert.match(await page.title(),/Library User Dashboard/);await page.getByRole('heading',{name:'Welcome back, Shared',exact:true}).waitFor();assert.equal(await page.locator('#sidebar-library').textContent(),'Library One · Library Two');assert.equal(await page.locator('#scope').textContent(),'All registered libraries');
        assert.equal(await page.locator('.stat').filter({hasText:'Approved Services'}).locator('strong').textContent(),'27');assert.equal(await page.locator('.stat').filter({has:page.locator('.stat-label').getByText('Available Sessions',{exact:true})}).locator('strong').textContent(),'Unavailable');
        async function scope(value){
          const wasDashboard=page.url().endsWith('#dashboard')||!page.url().includes('#');
          if(wasDashboard){
            await page.locator('.stat').filter({hasText:'Approved Services'}).click();
            await page.waitForURL('**#services');await page.locator('#content[aria-busy=false]').waitFor();
          }
          await page.selectOption('#workspace-library',value);
          await page.locator('#content[aria-busy=false]').waitFor();
          assert.equal(await page.locator('#workspace-library').inputValue(),value);
          if(wasDashboard){
            await page.locator('#nav-toggle').click();await page.locator('nav > a').click();
            await page.waitForURL('**#dashboard');await page.locator('#content[aria-busy=false]').waitFor();
          }
        }
        assert.equal(await page.locator('.library-user-metrics .role-dashboard-metric').count(),6);assert.equal(await page.locator('.library-user-dashboard-details .panel').count(),2);assert.equal(await page.locator('.role-dashboard-recent-panel.library-user-recent-panel').count(),1);assert.equal(await page.locator('#notification').innerText(),'');assert.equal(await page.locator('#page-actions').locator('*').count(),0);
        await scope('2');assert.equal(await page.locator('#scope').textContent(),'Library Two');assert.equal(await page.locator('.stat').filter({hasText:'Approved Services'}).locator('strong').textContent(),'2');await scope('');
        const sidebar=page.locator('#sidebar'),toggle=page.locator('#nav-toggle');await toggle.click();await toggle.click();assert.equal(await sidebar.isVisible(),false);await toggle.click();
        assert.deepEqual(await page.locator('nav > *').evaluateAll((items)=>items.map((item)=>item.tagName==='A'?{menu:item.textContent,links:[]}:{menu:item.querySelector('summary').textContent,links:[...item.querySelectorAll('a')].map((link)=>[link.textContent,link.dataset.page])})),[
          {menu:'Dashboard',links:[]},{menu:'Services',links:[['Browse Services','services'],['My Service Requests','requests']]},
          {menu:'Sessions',links:[['Available Sessions','sessions'],['My Joined Sessions','joined-sessions']]},
          {menu:'My Libraries',links:[['View','my-libraries']]},
          {menu:'Time Credits',links:[['My Credits','credits'],['Transaction History','transactions']]},
          {menu:'My Profile',links:[['View Profile','profile'],['Edit Profile','edit-profile'],['Change Password','change-password']]},
        ]);
        assert.equal(await page.locator('nav').getByText(/Log out|Logout/).count(),0);assert(await page.locator('.topbar #logout').isVisible());
        for(const group of await page.locator('nav details').all()){
          if(await group.getAttribute('open')!==null)await group.locator('summary').click();await group.locator('summary').click();assert.notEqual(await group.getAttribute('open'),null);await group.locator('summary').click();assert.equal(await group.getAttribute('open'),null);await group.locator('summary').click();
        }
        const layout=await sidebar.evaluate((node)=>{const css=getComputedStyle(node),r=node.getBoundingClientRect();return{overflow:css.overflowY,scrollbar:css.scrollbarWidth,webkit:getComputedStyle(node,'::-webkit-scrollbar').display,gutter:node.offsetWidth-node.clientWidth,horizontal:node.scrollWidth>node.clientWidth,top:r.top,header:document.querySelector('.topbar').getBoundingClientRect().bottom,bottom:r.bottom,viewport:innerHeight,scrolls:node.scrollHeight>node.clientHeight};});
        assert.equal(layout.overflow,'auto');assert.equal(layout.scrollbar,'thin');assert.equal(layout.webkit,'block');assert(layout.gutter>=0 && layout.gutter<=8);assert.equal(layout.horizontal,false);assert.equal(layout.top,layout.header);assert(layout.bottom<=layout.viewport+1);
        if(layout.scrolls){
          await sidebar.hover({position:{x:140,y:80}});await page.mouse.wheel(0,400);await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);await sidebar.evaluate((n)=>n.scrollTop=0);await sidebar.focus();await page.keyboard.press('PageDown');await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);
          if(mobile){await sidebar.evaluate((n)=>n.scrollTop=0);const cdp=await context.newCDPSession(page),box=await sidebar.boundingBox(),x=box.x+140,y=box.y+Math.min(box.height-30,350);await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});for(let step=1;step<=8;step++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-step*22}]});await page.waitForTimeout(16);}await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);await cdp.detach();}
        }
        await page.keyboard.press('Escape');assert.equal(await sidebar.isVisible(),false);await toggle.click();await page.locator('#nav-backdrop').click({position:{x:viewport.width-20,y:150}});assert.equal(await sidebar.isVisible(),false);
        async function navigate(group,name,hash){
          await toggle.click();const item=page.locator('nav details').filter({has:page.locator('summary').filter({hasText:new RegExp('^'+group+'$')})});await item.locator('summary').scrollIntoViewIfNeeded();if(await item.getAttribute('open')===null)await item.locator('summary').click();await item.getByRole('link',{name,exact:true}).click();await page.waitForURL('**#'+hash);await page.waitForFunction((p)=>document.querySelector('nav a[aria-current=page]')?.dataset.page===p,hash);await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await sidebar.isVisible(),false);assert.equal(await item.getAttribute('class'),'active');assert.equal(await item.locator('a[aria-current=page]').getAttribute('data-page'),hash);
        }
        await navigate('Services','Browse Services','services');
        assert.equal(await page.locator('.library-user-service-card').count(),20);
        assert.equal(await page.locator('.library-user-service-photo').count(),20);
        assert.equal(await page.locator('.library-user-service-overline').count(),20);
        assert.equal(await page.locator('.library-user-service-meta').count(),20);
        assert.equal(await page.locator('.library-user-service-overline').first().innerText(),'LEARNING SUPPORT SERVICE');
        const palette=await page.locator('.library-user-service-overline').first().evaluate(el=>({
          color:getComputedStyle(el).color,
          cardBorder:getComputedStyle(el.closest('.library-user-service-card')).borderTopColor,
          panel:getComputedStyle(el.closest('.library-user-service-card').querySelector('.library-user-service-meta')).backgroundColor
        }));
        assert.equal(palette.color,'rgb(13, 129, 119)');
        assert.equal(palette.cardBorder,'rgb(10, 136, 124)');
        assert.equal(palette.panel,'rgb(248, 251, 252)');
        const photo=await page.request.get(base+'/service-images/library-learning-photo-sprite.jpg');
        assert.equal(photo.status(),200);
        assert.match(photo.headers()['content-type']||'',/image\/jpeg/);
        assert((await photo.body()).length>100000,'Library User category pictures must not be tiny pixelated assets');
        const imageDimensions=await page.evaluate(async()=>{
          const img=new Image();img.src='/service-images/library-learning-photo-sprite.jpg';
          await img.decode();return [img.naturalWidth,img.naturalHeight];
        });
        assert.deepEqual(imageDimensions,[2560,600],'The full-resolution local library-learning sprite must load');
        assert.match(await page.locator('.library-user-service-photo').first().evaluate((el)=>getComputedStyle(el).backgroundImage),/library-learning-photo-sprite\.jpg/);
        const imageHeights=await page.locator('.library-user-service-photo').evaluateAll((photos)=>photos.slice(0,3).map(photo=>Math.round(photo.getBoundingClientRect().height)));
        assert(imageHeights.every(height=>height>=115),'Service card photos should stay visible at every viewport');
        if(viewport.width>=1100){
          const rows=await page.locator('.library-user-service-card').evaluateAll(cards=>cards.slice(0,3).map(card=>{
            const rect=card.getBoundingClientRect();
            const actions=card.querySelector('.library-user-service-actions').getBoundingClientRect();
            return {bottom:Math.round(rect.bottom),buttons:Math.round(actions.bottom)};
          }));
          assert.equal(new Set(rows.map(row=>row.bottom)).size,1,'Cards in the same row should align');
          assert.equal(new Set(rows.map(row=>row.buttons)).size,1,'Card action buttons should align');
        }
        assert.equal(await page.locator('.library-user-service-card button.library-user-service-request').count(),20);
        assert.equal(await page.locator('.library-user-service-card button.library-user-service-view').count(),20);
        assert.equal(await page.locator('#content table').count(),0);
        assert.equal(await page.locator('#status').count(),0);
        await page.getByText('27 records · page 1 of 2',{exact:true}).waitFor();
        assert(!(await page.locator('#content').innerText()).includes('Rejected proposal'));assert(!(await page.locator('#content').innerText()).includes('Private Volunteer note'));
        await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('27 records · page 2 of 2',{exact:true}).waitFor();
        await page.selectOption('#filter-categoryId','2');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('2 records · page 1 of 1',{exact:true}).waitFor();await scope('2');await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();await page.locator('.library-user-service-card').getByText('Library Two Computing',{exact:true}).waitFor();await scope('');
        await page.fill('#search','Digital');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();
        await page.getByRole('button',{name:'View Details',exact:true}).click();
        await page.locator('#record-dialog[open].request-details-dialog.library-user-service-dialog').waitFor();
        await page.locator('#record-dialog[open]').getByText('Learn safe digital skills',{exact:true}).waitFor();
        await page.locator('#record-dialog[open] .request-details-overline').getByText('LEARNING SUPPORT SERVICE',{exact:true}).waitFor();
        assert.equal(await page.locator('#record-dialog .library-user-service-detail-photo').count(),1);
        assert.equal(await page.locator('#record-dialog .request-details-item').count(),3);
        assert.equal(await page.locator('#record-dialog .request-details-person').count(),2);
        assert(!(await page.locator('#record-dialog').innerText()).includes('Internal service note'));
        await page.getByRole('button',{name:'Close',exact:true}).click();
        await page.waitForFunction(()=>!document.querySelector('#record-dialog').classList.contains('library-user-service-dialog'));
        await page.getByRole('button',{name:'Request Service',exact:true}).click();await page.locator('#record-dialog[open]').getByText('Library One',{exact:true}).waitFor();await page.locator('#record-dialog').getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(data.store.state.Service_requests.length,requestCount);
        await page.getByRole('button',{name:'Request Service',exact:true}).click();await page.locator('#record-dialog').getByRole('button',{name:'Submit',exact:true}).click();assert.equal(await page.locator('#edit-request_reason').evaluate((node)=>node.validity.valid),false);assert.equal(data.store.state.Service_requests.length,requestCount);
        const reason='Browser digital learning request';await page.fill('#edit-request_reason',reason);
        let releaseRequest,requestStarted;const started=new Promise((resolve)=>{requestStarted=resolve;});await page.route('**/api/library-user/requests',async(route)=>{if(route.request().method()==='POST')await new Promise((resolve)=>{releaseRequest=resolve;requestStarted();});await route.continue();});
        await page.locator('#record-dialog').getByRole('button',{name:'Submit',exact:true}).click();await started;assert(await page.locator('#record-dialog').getByRole('button',{name:'Submit',exact:true}).isDisabled());await page.locator('#record-dialog .editor-form').evaluate((form)=>form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));releaseRequest();
        await page.waitForURL('**#requests');await page.getByText('Service requested. Your request is Awaiting Response from Volunteer (status 3). No time credits were deducted.',{exact:true}).waitFor();await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await page.locator('#workspace-library').inputValue(),'1');assert.equal(data.store.state.Service_requests.filter((r)=>r.request_reason===reason).length,1);const created=data.store.state.Service_requests.find((r)=>r.request_reason===reason);assert.equal(created.luid,10);assert.equal(created.status_id,3);await page.unroute('**/api/library-user/requests');
        await navigate('Services','Browse Services','services');await page.getByRole('button',{name:'Request Service',exact:true}).click();await page.fill('#edit-request_reason','A duplicate browser attempt');await page.locator('#record-dialog').getByRole('button',{name:'Submit',exact:true}).click();await page.locator('#record-dialog').getByText('You already have a Pending or Approved request for this service. View it in My Service Requests.',{exact:true}).waitFor();await page.locator('#record-dialog').getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(data.store.state.Service_requests.length,requestCount+1);
        await navigate('Services','My Service Requests','requests');await scope('');for(const caption of ['Request ID','Service Name','Volunteer','Library Name','Request Date','Request Reason','Status'])await page.getByRole('columnheader',{name:caption,exact:true}).waitFor();await page.getByText('29 records · page 1 of 2',{exact:true}).waitFor();await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('29 records · page 2 of 2',{exact:true}).waitFor();
        await page.fill('#search',reason);await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();assert.equal(await page.locator('tbody button').count(),1);await page.getByRole('button',{name:`View record ${created.request_id}`,exact:true}).click();await page.locator('#record-dialog[open]').getByText(reason,{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
        const volunteer=await browser.newContext();try{
          const loginSession=await volunteer.request.get(base+'/api/session').then((r)=>r.json());assert.equal((await volunteer.request.post(base+'/login',{headers:{'X-CSRF-Token':loginSession.csrfToken},data:{username:'tutor',password:PASSWORD}})).status(),200);const session=await volunteer.request.get(base+'/api/session').then((r)=>r.json());assert.equal((await volunteer.request.post(base+`/api/volunteer/requests/${created.request_id}/approve`,{headers:{'X-CSRF-Token':session.csrfToken},data:{}})).status(),200);
        }finally{await volunteer.close();}
        await page.getByRole('button',{name:'Refresh',exact:true}).click();await page.locator('tbody').getByText('Approved',{exact:true}).waitFor();await page.fill('#status','Approved');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();
        assert.deepEqual(data.store.state.Libraryusers_libraries,originalCredits);assert.deepEqual(data.store.state.Volunteers_libraries,originalVolunteerCredits);assert.deepEqual(data.store.state.Transactions,originalTransactions);
        await navigate('Sessions','Available Sessions','sessions');await page.getByText(SESSION_REASON,{exact:true}).waitFor();assert.equal(await page.locator('#content button,#content table').count(),0);
        await navigate('Sessions','My Joined Sessions','joined-sessions');await page.getByText(JOINED_REASON,{exact:true}).waitFor();assert.equal(await page.locator('#content button,#content table').count(),0);assert(!(await page.locator('#content').innerText()).includes('Private unlinked session'));

        // Render verified attendance in an isolated browser response. The
        // normal in-memory fixture remains unavailable without Phase 8 schema.
        const verifiedRow={
          id:42,session_id:7,session_title:'Verified coding session',
          service_name:'Java tutoring',volunteer:'Example Tutor',
          library_name:'Library One',library_id:1,session_date:'2026-10-28',
          start_time:'14:00',end_time:'15:00',platform:'Google Meet',
          attendance_status:'Present',status_name:'Online Session Completed',
          confirmed_at_utc:'2026-10-28T13:00:00Z'
        };
        await page.route('**/api/library-user/joined-sessions*',async(route)=>{
          const single=new URL(route.request().url()).pathname.endsWith('/joined-sessions/42');
          const payload=single?{record:verifiedRow,scope:'confirmed-attendance'}
            :{available:true,rows:[verifiedRow],total:1,page:1,pageSize:20,scope:'confirmed-attendance'};
          await route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(payload)});
        });
        await navigate('Sessions','Available Sessions','sessions');
        await navigate('Sessions','My Joined Sessions','joined-sessions');
        await page.locator('tbody tr').getByText('Verified coding session',{exact:true}).waitFor();
        await page.locator('tbody tr').getByText('Present',{exact:true}).waitFor();
        assert.equal(await page.locator('tbody tr').count(),1);
        assert.equal(await page.locator('tbody a').count(),0);
        await page.locator('tbody tr button').first().click();
        await page.locator('#record-dialog[open]').getByText('Verified coding session',{exact:true}).waitFor();
        await page.getByRole('button',{name:'Close',exact:true}).click();
        await page.unroute('**/api/library-user/joined-sessions*');
        await navigate('My Libraries','View','my-libraries');
        assert.equal(await page.locator('.library-user-library-card').count(),2);
        await page.locator('.library-user-library-card').getByText('MEM001',{exact:true}).waitFor();
        await page.locator('.library-user-library-card').getByText('MEM002',{exact:true}).waitFor();
        assert.equal(await page.locator('.library-user-library-picture, .library-user-library-card img').count(),0);
        assert.equal(await page.locator('#workspace-library').count(),0);
        assert(!(await page.locator('#content').innerText()).includes('Library Three'));
        await navigate('Time Credits','My Credits','credits');await page.getByText('2 records · page 1 of 1',{exact:true}).waitFor();await page.locator('tbody tr').filter({has:page.getByText('MEM001',{exact:true})}).getByText('0',{exact:true}).waitFor();await page.locator('tbody tr').filter({has:page.getByText('MEM002',{exact:true})}).getByText('8',{exact:true}).waitFor();
        await scope('2');await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();assert(!(await page.locator('#content').innerText()).includes('MEM001'));await page.getByRole('button',{name:'View record 2',exact:true}).click();await page.locator('#record-dialog[open]').getByText('MEM002',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();await scope('');
        data.store.state.Libraryusers_libraries.find((m)=>m.llid===2).credit_balance=null;await navigate('Time Credits','My Credits','credits');await page.locator('tbody tr').filter({has:page.getByText('MEM002',{exact:true})}).getByText('—',{exact:true}).waitFor();data.store.state.Libraryusers_libraries.find((m)=>m.llid===2).credit_balance=8;await navigate('Time Credits','My Credits','credits');
        await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);for(const table of document.querySelectorAll('.table-scroll'))table.scrollLeft=0;});await page.screenshot({path:path.join(artifacts,`credits-${viewport.width}x${viewport.height}.png`)});
        await navigate('Time Credits','Transaction History','transactions');await page.getByText(TRANSACTION_REASON,{exact:true}).waitFor();assert.equal(await page.locator('#content table').count(),0);
        await navigate('My Profile','View Profile','profile');await page.locator('#content .library-user-profile-details > div').filter({has:page.locator('dt').getByText('Role',{exact:true})}).locator('dd').getByText('Library User',{exact:true}).waitFor();await navigate('My Profile','Edit Profile','edit-profile');await page.fill('#edit-first_name','Updated Reader');await page.locator('.editor-form').getByRole('button',{name:'Save',exact:true}).click();await page.waitForURL('**#profile');await page.getByText('Updated Reader',{exact:true}).waitFor();
        await navigate('My Profile','Change Password','change-password');await page.fill('#edit-current_password',PASSWORD);await page.fill('#edit-password','ReaderChanged123');await page.fill('#edit-confirm_password','ReaderChanged123');await page.locator('.editor-form').getByRole('button',{name:'Save',exact:true}).click();await page.waitForURL('**#profile');await page.getByText('Password changed. Other sessions will require login on their next protected request.',{exact:true}).waitFor();
        await toggle.click();await page.locator('nav > a').click();await page.waitForURL('**#dashboard');await page.waitForFunction(()=>document.querySelector('nav a[aria-current=page]')?.dataset.page==='dashboard');await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await sidebar.isVisible(),false);assert.equal(await page.locator('.stat').filter({hasText:'Approved Requests'}).locator('strong').textContent(),'2');await page.getByRole('link',{name:'Browse Services',exact:true}).click();await page.waitForURL('**#services');await page.locator('#content[aria-busy=false]').waitFor();
        for(const route of ['services/2','services/6','services/8','requests/9','requests/10','requests/11','credits/4'])assert.equal((await page.request.get(base+'/api/library-user/'+route)).status(),404);assert.equal((await page.request.get(base+'/api/library-user/services?libraryId=3')).status(),403);for(const resource of ['sessions','joined-sessions','transactions'])assert.equal((await page.request.get(base+'/api/library-user/'+resource+'/99')).status(),409);
        const {csrfToken}=await page.request.get(base+'/api/session').then((r)=>r.json());for(const route of ['sessions/99/join','requests/3/approve','credits/1'])assert.equal((await page.request.post(base+'/api/library-user/'+route,{headers:{'X-CSRF-Token':csrfToken},data:{}})).status(),405);
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await toggle.click();await page.locator('nav summary').filter({hasText:/^My Profile$/}).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(artifacts,`navigation-${viewport.width}x${viewport.height}.png`)});await page.keyboard.press('Escape');await page.click('#logout');await page.waitForURL('**/login');assert.deepEqual(errors,[]);
        console.log(`${viewport.width}x${viewport.height}: every Library User menu, approved browsing/category/library filters, request/duplicate controls, Volunteer response refresh, separate credits, safe sessions/history, profile/password and responsive navigation passed`);
      }finally{await context.close();server.closeAllConnections();await new Promise((resolve)=>server.close(resolve));}
    }
    console.log(`Library User screenshots: ${artifacts}`);
  }finally{await browser.close();}
})().catch((error)=>{console.error(error);process.exitCode=1;});
