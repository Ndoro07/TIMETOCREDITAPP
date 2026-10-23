const {chromium}=require('playwright');
const {createApp}=require('../backend/app');
const {fixtures,TEST_PASSWORD}=require('../fixtures/admin');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const data=fixtures();
 for(let id=2;id<=25;id++){
  data.records.services.push({...data.records.services[0],id,service_name:`Reading ${id}`,description:`Reading support ${id}`,status_name:id%2?'Approved':'Pending'});
  data.records.requests.push({...data.records.requests[0],id,service_id:id,service_name:`Reading ${id}`,request_reason:`Reading practice ${id}`,status_name:id%2?'Pending':'Approved'});
 }
 const server=createApp({repository:data.identityRepository,adminRepository:data.adminRepository,sessionSecret:randomBytes(32).toString('hex')}).listen(0,'127.0.0.1');await once(server,'listening');
 const artifacts=fs.mkdtempSync(path.join(os.tmpdir(),'library-sidebar-'));
 let browser;
 try{
  browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
  for(const viewport of[{width:1440,height:900},{width:1366,height:600},{width:390,height:640},{width:320,height:568},{width:844,height:390}]){
   const mobile=viewport.width<600;
   const context=await browser.newContext({viewport,isMobile:mobile,hasTouch:mobile});const page=await context.newPage();page.setDefaultTimeout(10000);
   const errors=[];page.on('pageerror',(error)=>errors.push(error.message));
   try{
    await page.goto(`http://127.0.0.1:${server.address().port}/login`);await page.locator('#submit:not([disabled])').waitFor();await page.fill('#username','admin-test');await page.fill('#password',TEST_PASSWORD);await page.click('#submit');await page.waitForURL('**/dashboard/admin');await page.locator('#content[aria-busy=false]').waitFor();
    const sidebar=page.locator('#sidebar'),toggle=page.locator('#nav-toggle');
    assert.equal(await sidebar.isVisible(),false);
    await toggle.click();assert.equal(await sidebar.isVisible(),true);await toggle.click();assert.equal(await sidebar.isVisible(),false);await toggle.click();
    const groups=await page.locator('nav summary').allTextContents();const serviceIndex=groups.indexOf('Services');assert(serviceIndex>0);assert.equal(groups[serviceIndex-1],'Service Categories');assert.equal(groups[serviceIndex+1],'Online Sessions');
    assert(!groups.includes('Logout'));assert.equal(await page.locator('nav a').filter({hasText:/^Logout$/}).count(),0);assert.equal(await page.locator('.topbar #logout').isVisible(),true);
    const services=page.locator('nav details').filter({has:page.locator('summary').filter({hasText:/^Services$/})});await services.locator('summary').click();assert.deepEqual(await services.locator('a').allTextContents(),['View Services','View Service Requests']);
    await page.locator('nav details').evaluateAll((details)=>details.forEach((item)=>item.open=true));
    const geometry=await sidebar.evaluate((node)=>{const css=getComputedStyle(node),rect=node.getBoundingClientRect(),header=document.querySelector('.topbar').getBoundingClientRect();return{overflow:css.overflowY,scrollbar:css.scrollbarWidth,webkit:getComputedStyle(node,'::-webkit-scrollbar').display,gutter:node.offsetWidth-node.clientWidth,scrollHeight:node.scrollHeight,height:node.clientHeight,width:node.scrollWidth,clientWidth:node.clientWidth,top:rect.top,headerBottom:header.bottom,bottom:rect.bottom,viewport:innerHeight};});
    assert.equal(geometry.overflow,'auto');assert.equal(geometry.scrollbar,'none');assert.equal(geometry.webkit,'none');assert.equal(geometry.gutter,0);assert(geometry.scrollHeight>geometry.height);assert.equal(geometry.width,geometry.clientWidth);assert(Math.abs(geometry.top-geometry.headerBottom)<1);assert(geometry.bottom<=geometry.viewport+1);
    await sidebar.hover({position:{x:140,y:80}});await page.mouse.wheel(0,480);await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);
    await sidebar.evaluate((node)=>node.scrollTop=0);await sidebar.focus();await page.keyboard.press('PageDown');await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);
    if(mobile){
     await sidebar.evaluate((node)=>node.scrollTop=0);const cdp=await context.newCDPSession(page);const box=await sidebar.boundingBox();const y=box.y+Math.min(box.height-35,350),x=box.x+140;
     await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x,y}]});
     for(let step=1;step<=8;step++){await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x,y:y-step*22}]});await page.waitForTimeout(16);}
     await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForFunction(()=>document.querySelector('#sidebar').scrollTop>0);await cdp.detach();
    }
    await page.locator('nav a[data-page="change-password"]').click();await page.waitForURL('**#change-password');assert.equal(await sidebar.isVisible(),false);await toggle.click();assert.equal(await sidebar.isVisible(),true);await page.keyboard.press('Escape');assert.equal(await sidebar.isVisible(),false);
    await toggle.click();await page.locator('#nav-backdrop').click({position:{x:viewport.width-30,y:100}});assert.equal(await sidebar.isVisible(),false);
    async function navigate(name,hash){await toggle.click();await services.locator('summary').scrollIntoViewIfNeeded();if(await services.getAttribute('open')===null)await services.locator('summary').click();await services.getByRole('link',{name,exact:true}).click();await page.waitForURL(`**#${hash}`);await page.waitForFunction((current)=>document.querySelector('nav a[aria-current=page]')?.dataset.page===current,hash);await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await sidebar.isVisible(),false);}
    await navigate('View Services','services');
    for(const heading of['Service Name','Category Name','Volunteer','Description','Time Credit','Status Name','Created At'])await page.getByRole('columnheader',{name:heading,exact:true}).waitFor();
    await page.getByText('Individual mathematics support',{exact:true}).waitFor();assert.equal(await page.locator('tbody tr').count(),20);
    await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('25 records · page 2 of 2',{exact:true}).waitFor();
    await page.fill('#search','Mathematics');await page.fill('#status','Approved');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();
    await page.getByRole('button',{name:'View record 1',exact:true}).click();await page.locator('#record-dialog[open]').getByText('Individual mathematics support',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
    assert.equal(await page.locator('#page-actions button,#page-actions a,tbody button:not(.text-button)').count(),0);
    await navigate('View Service Requests','requests');
    for(const heading of['Requester','Service Name','Request Reason','Request Date','Status Name','Volunteer'])await page.getByRole('columnheader',{name:heading,exact:true}).waitFor();
    await page.locator('tbody').getByText('Alex',{exact:true}).first().waitFor();
    await page.getByRole('button',{name:'Next',exact:true}).click();await page.getByText('25 records · page 2 of 2',{exact:true}).waitFor();
    await page.fill('#search','Revision');await page.fill('#status','Pending');await page.getByRole('button',{name:'Search',exact:true}).click();await page.getByText('1 record · page 1 of 1',{exact:true}).waitFor();
    await page.getByRole('button',{name:'View record 1',exact:true}).click();await page.locator('#record-dialog[open]').getByText('Alex',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
    for(const resource of['services','requests']){
     assert.equal((await page.request.get(`http://127.0.0.1:${server.address().port}/api/admin/${resource}/99`)).status(),404);
     assert.equal((await page.request.get(`http://127.0.0.1:${server.address().port}/api/admin/${resource}?libraryId=2`)).status(),403);
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await toggle.click();await services.locator('summary').scrollIntoViewIfNeeded();await page.screenshot({path:path.join(artifacts,`sidebar-${viewport.width}x${viewport.height}.png`)});await page.keyboard.press('Escape');
    await page.click('#logout');await page.waitForURL('**/login');assert.deepEqual(errors,[]);
    console.log(`${viewport.width}x${viewport.height}: hidden scrollbar, wheel/keyboard${mobile?'/touch':''}, all menus reachable, header alignment, Services/Requests and navigation passed`);
   }finally{await context.close();}
  }
  console.log(`Sidebar screenshots: ${artifacts}`);
 }finally{if(browser)await browser.close();server.closeAllConnections();await new Promise((resolve)=>server.close(resolve));}
})().catch((error)=>{console.error(error);process.exitCode=1;});
