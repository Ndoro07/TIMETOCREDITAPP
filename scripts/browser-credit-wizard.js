const {chromium}=require('playwright');
const {once}=require('node:events');
const {randomBytes}=require('node:crypto');
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createApp}=require('../backend/app');
const {makeOperatorAppFixture}=require('../fixtures/operator-app');
const {PASSWORD}=require('../fixtures/write-store');

function accountingFixture(){
  const state={attendance:false,processed:false,attendanceCalls:0,processCalls:0};
  const session={id:9,session_title:'Digital skills group',service_name:'Digital skills',volunteer:'Tutor Example',
    library_name:'Central Library',session_date:'2026-10-21',start_time:'10:00',end_time:'11:00',platform:'Teams',
    status_id:6,status_name:'Completed',linked_requests:2,credit_processing_status:'Attendance required',credit_processing_selectable:true};
  const processed={...session,id:10,session_title:'Processed reading group',credit_processing_status:'Processed',credit_processing_selectable:false};
  const learners=()=>[
    {participant_id:21,request_id:41,requester:'First Learner',attendance:state.attendance?'Present':'Not confirmed',confirmed:state.attendance,processed:state.processed,credit_amount:2,learner_balance:6,enough_credits:true},
    {participant_id:22,request_id:42,requester:'Second Learner',attendance:state.attendance?'Absent':'Not confirmed',confirmed:state.attendance,processed:false,credit_amount:2,learner_balance:6,enough_credits:true},
  ];
  return {state,service:{enabled:true,
    async listSessions(context,options){
      assert.deepEqual(context,{personId:12,libraryId:1,role:'Operator'});
      let rows=[{...session,credit_processing_status:state.processed?'Processed':'Attendance required',credit_processing_selectable:!state.processed},processed];
      if(options.search)rows=rows.filter(row=>JSON.stringify(row).toLowerCase().includes(options.search.toLowerCase()));
      return {available:true,rows,total:rows.length,page:options.page,pageSize:options.pageSize};
    },
    async preview(context,id){
      assert.deepEqual(context,{personId:12,libraryId:1,role:'Operator'});assert.equal(id,9);
      return {available:true,session:{id:9,title:session.session_title,date:session.session_date,start_time:session.start_time,end_time:session.end_time,
        platform:session.platform,volunteer:session.volunteer,library:session.library_name,status_id:6,status_name:'Completed',linked_requests:2},
        learners:learners(),confirmed:state.attendance?2:0,present:state.attendance?1:0,absent:state.attendance?1:0,
        can_confirm_attendance:!state.attendance,can_process_credits:state.attendance&&!state.processed,
        volunteer_balance:10,volunteer_balance_after:state.attendance?12:10,credits_per_attendee:2,
        credits_to_transfer:state.attendance?2:0,warnings:state.processed?['All confirmed attendees have already been processed; no repeat transfer is possible.']:[]};
    },
    async confirmAttendance(context,id,body){
      assert.deepEqual(context,{personId:12,libraryId:1,role:'Operator'});assert.equal(id,9);
      assert.deepEqual(body,{decisions:[{participant_id:21,attended:true},{participant_id:22,attended:false}]});
      state.attendanceCalls++;state.attendance=true;
      return {saved:true,recorded:2,message:'Attendance saved.'};
    },
    async processCredits(context,id,body){
      assert.deepEqual(context,{personId:12,libraryId:1,role:'Operator'});assert.equal(id,9);assert.deepEqual(body,{});
      state.processCalls++;
      await new Promise(resolve=>setTimeout(resolve,50));
      if(state.processed)return {saved:true,already_processed:true,processed:1,total_credits:2,total_spent:2,total_earned:2,
        transactions:[{learner:'First Learner',spent_credits:2,earned_credits:2}],message:'These credits were already processed.'};
      state.processed=true;
      return {saved:true,already_processed:false,processed:1,total_credits:2,total_spent:2,total_earned:2,
        transactions:[{learner:'First Learner',spent_credits:2,earned_credits:2}],message:'Processed 2 credits for one attending learner.'};
    },
  }};
}

(async()=>{
  const artifacts=fs.mkdtempSync(path.join(os.tmpdir(),'credit-wizard-browser-'));
  const browser=await chromium.launch({executablePath:process.env.BROWSER_EXECUTABLE||undefined,headless:true,args:['--no-sandbox']});
  try{
    for(const viewport of [{width:1440,height:900},{width:390,height:700}]){
      const fixture=makeOperatorAppFixture(),accounting=accountingFixture();
      const server=createApp({...fixture,repository:fixture.identityRepository,sessionAccountingService:accounting.service,
        sessionSecret:randomBytes(32).toString('hex'),logger:{error(){}}}).listen(0,'127.0.0.1');
      await once(server,'listening');
      const context=await browser.newContext({viewport,isMobile:viewport.width<600,hasTouch:viewport.width<600});
      const page=await context.newPage();page.setDefaultTimeout(12000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
      try{
        const base=`http://127.0.0.1:${server.address().port}`;
        await page.goto(base+'/login');await page.locator('#submit:not([disabled])').waitFor();
        await page.fill('#username','librarian');await page.fill('#password',PASSWORD);await page.click('#submit');
        await page.waitForURL('**/dashboard/operator');await page.locator('#content[aria-busy=false]').waitFor();
        await page.locator('#nav-toggle').click();
        const group=page.locator('nav details').filter({has:page.locator('summary').filter({hasText:/^Time-Credits$/})});
        if(await group.getAttribute('open')===null)await group.locator('summary').click();
        await group.getByRole('link',{name:'Process Credits',exact:true}).click();await page.waitForURL('**#process-transactions');
        await page.getByRole('heading',{name:'Step 1 · Choose a completed session'}).waitFor();
        for(const heading of ['Session name','Volunteer','Library','Session date','Start time','End time','Session status','Credit-processing status','Action'])
          await page.getByRole('columnheader',{name:heading,exact:true}).waitFor();
        const processedRow=page.locator('tbody tr').filter({hasText:'Processed reading group'});
        assert.equal(await processedRow.getByRole('button',{name:/Unavailable Processed reading group/}).isDisabled(),true);
        const next=page.locator('.credit-wizard-actions').getByRole('button',{name:'Next',exact:true});assert.equal(await next.isDisabled(),true);
        const eligible=page.locator('tbody tr').filter({hasText:'Digital skills group'});
        await eligible.getByRole('button',{name:/Select Digital skills group/}).click();assert.equal(await next.isDisabled(),false);await next.click();
        await page.getByRole('heading',{name:'Step 2 · Confirm actual attendance'}).waitFor();
        await page.selectOption('#credit-wizard-attendance-21','present');await page.selectOption('#credit-wizard-attendance-22','absent');
        await page.getByLabel(/I confirm these Present\/Absent decisions/).check();await page.getByRole('button',{name:'Save Attendance & Continue'}).click();
        await page.getByRole('heading',{name:'Step 3 · Review credit transfer'}).waitFor();
        assert.match(await page.locator('#content').innerText(),/Volunteer balance before\s*10/);
        assert.match(await page.locator('#content').innerText(),/Total credits to deduct\s*2/);
        assert.match(await page.locator('#content').innerText(),/Second Learner[\s\S]*Absent/);
        await page.getByRole('button',{name:'Back',exact:true}).click();
        await page.getByText('Attendance has been recorded and is read-only in this workflow.',{exact:true}).first().waitFor();
        await page.getByRole('button',{name:'Next',exact:true}).click();
        await page.getByLabel(/I have verified attendance and balances/).check();
        const process=page.getByRole('button',{name:'Confirm & Process Credits',exact:true});
        await process.evaluate(button=>{button.click();button.click();});
        await page.getByRole('heading',{name:'Step 4 · Processing result'}).waitFor();
        await page.getByRole('heading',{name:'Credit processing complete'}).waitFor();
        assert.equal(accounting.state.attendanceCalls,1);assert.equal(accounting.state.processCalls,1);
        assert.match(await page.locator('#content').innerText(),/First Learner[\s\S]*Spent 2 · Earned 2/);
        assert.equal(await page.getByRole('link',{name:'View Transactions'}).getAttribute('href'),'#transactions');
        assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);assert.deepEqual(errors,[]);
        await page.screenshot({path:path.join(artifacts,`credit-wizard-${viewport.width}.png`),fullPage:true});
        console.log(`Passed Librarian credit wizard ${viewport.width}x${viewport.height}`);
      }finally{
        await context.close();await new Promise(resolve=>{server.closeAllConnections();server.close(resolve);});
      }
    }
    console.log('Credit wizard browser checks passed. Screenshots: '+artifacts);
  }finally{await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
