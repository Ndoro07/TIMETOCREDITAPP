const{chromium}=require('playwright');const{createApp}=require('../backend/app');const{makeAdminAppFixture}=require('../fixtures/admin-app');
const{PASSWORD}=require('../fixtures/write-store');const{randomBytes}=require('node:crypto');const{once}=require('node:events');const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const artifacts=fs.mkdtempSync(path.join(os.tmpdir(),'admin-write-browser-'));
 const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
 try{
 for(const width of[1440,390]){
  const data=makeAdminAppFixture();const server=createApp({repository:data.identityRepository,adminRepository:data.adminRepository,adminService:data.adminService,sessionSecret:randomBytes(32).toString('hex')}).listen(0,'127.0.0.1');await once(server,'listening');
  const context=await browser.newContext({viewport:{width,height:1000}}),page=await context.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',(error)=>errors.push(error.message));
  try{
   await page.goto(`http://127.0.0.1:${server.address().port}/login`);await page.locator('#submit:not([disabled])').waitFor();await page.fill('#username','alex');await page.fill('#password',PASSWORD);await page.click('#submit');await page.waitForURL('**/dashboard/admin');await page.locator('#content[aria-busy=false]').waitFor();
   async function navigate(group,name,hash){await page.click('#nav-toggle');const detail=page.locator('nav details').filter({has:page.locator('summary').filter({hasText:group})});if(await detail.getAttribute('open')===null)await detail.locator('summary').click();await detail.getByRole('link',{name,exact:true}).click();await page.waitForURL(`**#${hash}`);await page.waitForFunction((p)=>document.querySelector('nav a[aria-current=page]')?.dataset.page===p,hash);await page.locator('#content[aria-busy=false]').waitFor();assert.equal(await page.locator('#sidebar').isVisible(),false);}
   async function save(form=page.locator('.editor-form')){await form.getByRole('button',{name:'Save',exact:true}).click();}
   async function personal(username){for(const[name,value]of Object.entries({first_name:'Browser',last_name:'Member',username,email:username+'@example.invalid',phone:'0123456789',street:'Main Street'}))await page.fill('#edit-'+name,value);await page.selectOption('#edit-location_id','1');}
   await navigate('Users','Add User','add-user');assert.equal(await page.locator('#edit-role option[value=Operator]').textContent(),'Librarian');await personal('browseruser');await page.selectOption('#edit-role','Library User');await page.fill('#edit-password','BrowserPassword123');await page.fill('#edit-confirm_password','WrongPassword123');await save();await page.getByText('Passwords do not match.',{exact:true}).waitFor();await page.fill('#edit-confirm_password','BrowserPassword123');
   await page.click('#nav-toggle');await page.keyboard.press('Escape');assert.equal(await page.inputValue('#edit-username'),'browseruser');
   await page.screenshot({path:path.join(artifacts,`add-user-${width}.png`),fullPage:true});
   let releaseRequest,requestStarted;const started=new Promise((resolve)=>{requestStarted=resolve;});
   await page.route('**/api/admin/users',async(route)=>{if(route.request().method()==='POST'){await new Promise((resolve)=>{releaseRequest=resolve;requestStarted();});}await route.continue();});
   await save();await started;assert.equal(await page.locator('.editor-form button[type=submit]').isDisabled(),true);releaseRequest();await page.waitForURL('**#users');await page.getByText('browseruser',{exact:true}).waitFor();
   let row=page.locator('tbody tr').filter({has:page.getByText('browseruser',{exact:true})});
   await row.getByRole('button',{name:/^View details for /}).click();
   await page.locator('#record-dialog[open]').waitFor();
   assert.equal(await page.locator('#dialog-title').textContent(),'Member details');
   await page.locator('#record-dialog .admin-user-detail').getByText('browseruser',{exact:true}).waitFor();
   await page.locator('#record-dialog').getByRole('button',{name:'Close',exact:true}).click();
   // Error responses must remain visible next to the users table even when scrolled.
   const userDetailUrl='**/api/admin/users/*';
   await page.route(userDetailUrl,async route=>{
     if(route.request().method()==='GET')await route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Member details temporarily unavailable.'})});
     else await route.continue();
   });
   await row.getByRole('button',{name:/^View details for /}).click();
   await page.locator('#record-dialog[open]').waitFor();
   await page.locator('#record-dialog').getByText('Member details temporarily unavailable.',{exact:true}).waitFor();
   await page.locator('#record-dialog').getByRole('button',{name:'Close',exact:true}).click();
   await page.unroute(userDetailUrl);
   // The Admin table exposes only View + More; actions remain member-specific.
   assert.equal(await row.locator('.admin-member-actions > button').count(),2);
   const moreTrigger=row.getByRole('button',{name:/^More actions for /});
   await moreTrigger.click();
   let menu=page.getByRole('menu',{name:/^More actions for /});
   await menu.waitFor();
   const position=await menu.boundingBox();
   assert(position.x>=0 && position.x+position.width<=width);
   await page.keyboard.press('Escape');
   await menu.waitFor({state:'detached'});
   assert.equal(await moreTrigger.getAttribute('aria-expanded'),'false');
   await moreTrigger.click();
   menu=page.getByRole('menu',{name:/^More actions for /});
   await menu.getByRole('menuitem',{name:/^Edit /}).click();
   await page.locator('#record-dialog[open]').waitFor();
   assert.equal(await page.inputValue('#edit-username'),'browseruser');
   await page.fill('#edit-first_name','Updated');await save(page.locator('#record-dialog .editor-form'));await page.locator('#record-dialog').waitFor({state:'hidden'});await page.getByText('Updated',{exact:true}).waitFor();
   row=page.locator('tbody tr').filter({has:page.getByText('browseruser',{exact:true})});
   await row.getByRole('button',{name:/^More actions for /}).click();
   await page.getByRole('menu').getByRole('menuitem',{name:/^Remove /}).click();
   await page.locator('#record-dialog').getByRole('button',{name:'Cancel',exact:true}).click();
   assert(data.store.state.Libraryusers_libraries.some((m)=>m.membership_no==='MEM006'));
   await row.getByRole('button',{name:/^More actions for /}).click();
   await page.getByRole('menu').getByRole('menuitem',{name:/^Remove /}).click();
   await page.getByRole('button',{name:'Remove from library',exact:true}).click();await page.locator('#record-dialog').waitFor({state:'hidden'});await page.getByText('browseruser',{exact:true}).waitFor({state:'hidden'});assert(data.store.state.Persons.some((p)=>p.username==='browseruser'));
   await navigate('Users','Register Existing Member','register-member');await page.fill('#edit-username','existing');await page.fill('#edit-email','existing@example.invalid');await page.selectOption('#edit-role','Library User');await page.check('#edit-confirmed');await save();await page.waitForURL('**#users');await page.getByText('existing',{exact:true}).waitFor();
   const shared=page.locator('tbody tr').filter({has:page.getByText('shared',{exact:true})});
   await shared.getByRole('button',{name:/^More actions for /}).click();
   const sharedMenu=page.getByRole('menu');
   assert.equal(await sharedMenu.getByRole('menuitem',{name:/^Edit /}).count(),0);
   await sharedMenu.getByRole('menuitem',{name:/^Remove /}).click();
   await page.getByRole('button',{name:'Remove from library',exact:true}).click();await page.getByText('Historical services or requests prevent removal of this membership.',{exact:true}).waitFor();await page.getByRole('button',{name:'Close',exact:true}).click();
   console.log(`${width}px: member View/Edit/Remove dialogs, visible API errors, safe removal, confirmation and writes passed`);
   for(const[resource,group,name,field,value]of[['cities','Cities & Locations','Manage Cities','city_name','Browser City'],['locations','Cities & Locations','Manage Locations','location_name','Browser Location'],['categories','Service Categories','Manage Categories','category_name','Browser Category']]){
    await navigate(group,name,'manage-'+resource);await page.getByRole('button',{name:'Add '+({cities:'city',locations:'location',categories:'category'}[resource]),exact:true}).click();await page.fill('#edit-'+field,value);if(resource==='locations')await page.selectOption('#edit-city_id','1');if(resource==='categories')await page.fill('#edit-description','Browser-tested description');await save(page.locator('#record-dialog .editor-form'));await page.locator('#record-dialog').waitFor({state:'hidden'});await page.getByText(value,{exact:true}).waitFor();
    let current=page.locator('tbody tr').filter({has:page.getByText(value,{exact:true})});await current.getByRole('button',{name:'Edit',exact:true}).click();await page.fill('#edit-'+field,value+' Edited');await save(page.locator('#record-dialog .editor-form'));await page.locator('#record-dialog').waitFor({state:'hidden'});await page.getByText(value+' Edited',{exact:true}).waitFor();
    current=page.locator('tbody tr').filter({has:page.getByText(value+' Edited',{exact:true})});await current.getByRole('button',{name:'Delete',exact:true}).click();await page.locator('#record-dialog').getByRole('button',{name:'Delete',exact:true}).click();await page.locator('#record-dialog').waitFor({state:'hidden'});await page.getByText(value+' Edited',{exact:true}).waitFor({state:'hidden'});
   }
   await navigate('Libraries','Manage Library','manage-library');await page.fill('#edit-library_name','Browser Library');await save();await page.waitForURL('**#library');await page.locator('#content').getByText('Browser Library',{exact:true}).waitFor();
   await navigate('My Profile','Edit Profile','edit-profile');await page.fill('#edit-first_name','Updated Admin');await save();await page.waitForURL('**#profile');await page.getByText('Updated Admin',{exact:true}).waitFor();
   await navigate('My Profile','Change Password','change-password');await page.fill('#edit-current_password',PASSWORD);await page.fill('#edit-password','BrowserChanged123');await page.fill('#edit-confirm_password','BrowserChanged123');await save();await page.waitForURL('**#profile');await page.getByText('Password changed. Other sessions will require login on their next protected request.',{exact:true}).waitFor();
   await navigate('Online Sessions','View Sessions','sessions');await page.getByText('No confirmed session-to-service relationship exists in the verified schema.',{exact:true}).waitFor();
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await page.click('#logout');await page.waitForURL('**/login');assert.deepEqual(errors,[]);
   console.log(`${width}px: shared-reference CRUD, assigned-library/profile edits, password/session renewal, mobile layout and logout passed`);
  }finally{await context.close();server.closeAllConnections();await new Promise((resolve)=>server.close(resolve));}
 }
 console.log(`Write-flow screenshots: ${artifacts}`);
 }finally{await browser.close();}
})().catch((error)=>{console.error(error);process.exitCode=1;});
