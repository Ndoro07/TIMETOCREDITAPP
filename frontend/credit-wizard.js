'use strict';
// Librarian Process Credits wizard (browser only).
//
// Step 1: choose a Completed session at the assigned library.
// Step 2: confirm Present/Absent for every linked Library User.
// Step 3: inspect the balances and calculated debit/credit totals.
// Step 4: show the transaction result or an explicit failure.
//
// The browser never chooses a credit amount or decides authorization.
// The backend accounting service independently validates each operation.
// Librarian-only guided client view. The Operator backend remains the authority for
// library scope, Completed sessions, attendance, balances and idempotent settlements.
const librarianCreditWizard = {
  sessionId:null, selectedSession:null, view:null, step:'choose', result:null,
  search:'', page:1, request:0
};
function creditWizardActive(run,request) {
  return isLibrarian && currentPage()==='process-transactions' &&
    run===generation && (request===undefined || request===librarianCreditWizard.request);
}
function creditWizardReset() {
  librarianCreditWizard.request+=1;
  librarianCreditWizard.sessionId=null;
  librarianCreditWizard.selectedSession=null;
  librarianCreditWizard.view=null;
  librarianCreditWizard.result=null;
  librarianCreditWizard.step='choose';
}
function creditWizardSteps(active) {
  const steps=[
    ['choose','Choose session'],
    ['attendance','Confirm attendance'],
    ['review','Review credits'],
    ['result','Result'],
  ];
  const order=steps.findIndex(([name])=>name===active);
  const list=element('ol',undefined,'credit-wizard-steps');
  list.setAttribute('aria-label','Credit processing steps');
  steps.forEach(([name,label],index)=>{
    const entry=element('li',undefined,'credit-wizard-step');
    entry.dataset.state=index===order?'current':index<order?'complete':'upcoming';
    if(index===order)entry.setAttribute('aria-current','step');
    entry.append(element('span',String(index+1),'credit-wizard-step-number'),
      element('span',label,'credit-wizard-step-label'));
    list.append(entry);
  });
  return list;
}
function creditWizardHeading() {
  const hero=element('div',undefined,'credit-wizard-hero');
  const words=element('div');
  words.append(element('p','LIBRARIAN · TIME-CREDITS','credit-wizard-overline'),
    element('h2','Process time credits'),
    element('p','Confirm real attendance, review balances and approve one protected transfer for each eligible learner.'));
  hero.append(words);
  return hero;
}
function creditWizardActions(...buttons) {
  const row=element('div',undefined,'credit-wizard-actions');
  row.append(...buttons);
  return row;
}
function creditWizardBackToList(run) {
  creditWizardReset();
  renderCreditProcessingWizard(run);
}
function creditWizardSummary(view) {
  const section=element('section',undefined,'credit-wizard-session');
  const copy=element('div');
  copy.append(element('p','SELECTED COMPLETED SESSION','credit-wizard-overline'),
    element('h3',String(view.session.title),'credit-wizard-session-title'));
  const time=[view.session.start_time,view.session.end_time].filter(Boolean).join('–');
  const sub=element('p',[view.session.volunteer,view.session.library,view.session.date,time,view.session.platform]
    .filter(Boolean).map(String).join(' · '),'credit-wizard-session-meta');
  copy.append(sub);
  section.append(copy);
  const chips=element('div',undefined,'credit-wizard-session-chips');
  chips.append(element('span',String(view.session.linked_requests)+' linked '+(view.session.linked_requests===1?'request':'requests'),'credit-wizard-chip'),
    element('span','Completed','credit-wizard-chip credit-wizard-chip--complete'));
  section.append(chips);
  return section;
}
function creditWizardPanel(title) {
  const card=panel(title);
  card.classList.add('credit-wizard-card');
  return card;
}
function creditWizardNotice(container,text,kind='info') {
  const p=element('p',text,'credit-wizard-message credit-wizard-message--'+kind);
  container.append(p);return p;
}
async function renderCreditProcessingWizard(run) {
  if(!creditWizardActive(run))return;
  if(librarianCreditWizard.sessionId) {
    await creditWizardLoadSelected(run);
    return;
  }
  await creditWizardChooseSession(run);
}
// STEP 1 — List and select sessions that the Librarian may review.
async function creditWizardChooseSession(run) {
  const request=++librarianCreditWizard.request;
  const query=new URLSearchParams({
    page:String(librarianCreditWizard.page),pageSize:'10',creditProcessing:'true'
  });
  if(librarianCreditWizard.search.trim())query.set('search',librarianCreditWizard.search.trim());
  let data;
  try{
    data=await api('sessions?'+query.toString());
  }catch(error){
    if(!creditWizardActive(run,request))return;
    content.replaceChildren(creditWizardHeading(),creditWizardSteps('choose'));
    const retryCard=creditWizardPanel('Could not load completed sessions');
    creditWizardNotice(retryCard,error.message,'warning');
    retryCard.append(creditWizardActions(action('Try again',()=>creditWizardChooseSession(run),'secondary')));
    content.append(retryCard);
    return;
  }
  if(!creditWizardActive(run,request))return;
  content.replaceChildren(creditWizardHeading(),creditWizardSteps('choose'));
  if(data.available!==true) {
    const blocked=creditWizardPanel('Session list unavailable');
    creditWizardNotice(blocked,data.reason||'Session reporting is not available.','warning');
    content.append(blocked);return;
  }
  const card=creditWizardPanel('Step 1 · Choose a completed session');
  const header=element('div',undefined,'credit-wizard-card-header');
  header.append(element('p','Only completed sessions from your assigned library can be selected.','credit-wizard-card-intro'),
    element('span',new Intl.NumberFormat().format(data.total)+' completed '+(data.total===1?'session':'sessions'),'credit-wizard-count'));
  card.append(header);
  const form=element('form',undefined,'credit-wizard-search');
  const input=element('input');
  input.type='search';input.name='search';input.maxLength=100;
  input.value=librarianCreditWizard.search;
  input.placeholder='Search completed sessions...';
  input.setAttribute('aria-label','Search completed sessions');
  const find=element('button','Search','button');find.type='submit';
  const reset=action('Reset',()=>{
    librarianCreditWizard.search='';librarianCreditWizard.page=1;
    creditWizardChooseSession(run);
  },'secondary');
  form.append(input,find,reset);
  form.addEventListener('submit',event=>{
    event.preventDefault();
    librarianCreditWizard.search=input.value.trim();
    librarianCreditWizard.page=1;
    creditWizardChooseSession(run);
  });
  card.append(form);
  const rows=Array.isArray(data.rows)?data.rows:[];
  if(rows.length){
    const scroll=element('div',undefined,'table-scroll credit-wizard-session-table-wrap');
    scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Completed sessions eligible for credit review');
    const grid=element('table',undefined,'credit-wizard-session-table');
    const head=element('thead'),heading=element('tr');
    for(const label of ['Session name','Volunteer','Library','Session date','Start time','End time','Session status','Credit-processing status','Action']){
      const cell=element('th',label);cell.scope='col';heading.append(cell);
    }
    head.append(heading);grid.append(head);
    const list=element('tbody');
    let nextSession=librarianCreditWizard.selectedSession&&rows.find(row=>Number(row.id)===Number(librarianCreditWizard.selectedSession.id))
      ?librarianCreditWizard.selectedSession:null;
    for(const row of rows) {
      const entry=element('tr');
      const titleCell=element('td');titleCell.append(element('strong',String(row.session_title||'Completed session'),'credit-wizard-row-title'));
      entry.append(titleCell,element('td',String(row.volunteer||'—')),element('td',String(row.library_name||'—')),
        element('td',String(row.session_date||'—')),element('td',String(row.start_time||'—')),
        element('td',String(row.end_time||'—')));
      const sessionStatus=element('td'),sessionBadge=element('span',String(row.status_name||'Completed'),'credit-wizard-status');
      sessionBadge.dataset.status='completed';sessionStatus.append(sessionBadge);entry.append(sessionStatus);
      const processingCell=element('td'),processingBadge=element('span',String(row.credit_processing_status||'Review required'),'credit-wizard-status');
      processingBadge.dataset.status=String(row.credit_processing_status||'review required').toLowerCase().replace(/\s+/g,'-');
      processingCell.append(processingBadge);entry.append(processingCell);
      const actionCell=element('td');
      const selectable=row.credit_processing_selectable===true;
      const selected=selectable&&Number(librarianCreditWizard.selectedSession?.id)===Number(row.id);
      const choose=action(selectable?(selected?'Selected':'Select'):row.credit_processing_status==='Processed'?'Processed':'Unavailable',()=>{
        librarianCreditWizard.selectedSession=row;
        for(const item of list.querySelectorAll('tr'))item.dataset.selected='false';
        for(const button of list.querySelectorAll('button'))if(!button.disabled)button.textContent='Select';
        entry.dataset.selected='true';choose.textContent='Selected';nextSession=row;next.disabled=false;
      },'secondary');
      choose.disabled=!selectable;choose.setAttribute('aria-label',(selectable?'Select ':'Unavailable ')+String(row.session_title||'session'));
      actionCell.append(choose);entry.append(actionCell);entry.dataset.selected=String(selected);
      list.append(entry);
    }
    grid.append(list);scroll.append(grid);card.append(scroll);
    const next=action('Next',()=>{if(nextSession)creditWizardSelectSession(nextSession,run);},'button');
    next.disabled=!nextSession;
    card.append(creditWizardActions(next));
  } else {
    creditWizardNotice(card,'No completed sessions match this search. Complete eligible online sessions on Monitor Sessions first.','warning');
  }
  const pagination=element('div',undefined,'credit-wizard-pagination');
  const count=Number(data.total)||0,pageSize=Number(data.pageSize)||10;
  const current=Number(data.page)||librarianCreditWizard.page;
  pagination.append(element('span','Page '+current+' of '+Math.max(1,Math.ceil(count/pageSize))));
  const controls=element('div',undefined,'credit-wizard-paging-actions');
  const previous=action('Previous',()=>{
    librarianCreditWizard.page=Math.max(1,current-1);creditWizardChooseSession(run);
  },'secondary');
  previous.disabled=current<=1;
  const next=action('Next',()=>{
    librarianCreditWizard.page=current+1;creditWizardChooseSession(run);
  },'secondary');
  next.disabled=current*pageSize>=count;
  controls.append(previous,next);pagination.append(controls);card.append(pagination);
  const explanation=element('p','Attendance is not assumed from linked requests. You must confirm who actually attended before any credit transfer.','credit-wizard-explanation');
  content.append(card,explanation);
}
async function creditWizardSelectSession(row,run) {
  if(!creditWizardActive(run)||!Number.isSafeInteger(Number(row.id))||
     Number(row.id)<1)return;
  librarianCreditWizard.sessionId=Number(row.id);
  librarianCreditWizard.selectedSession=row;
  librarianCreditWizard.result=null;
  librarianCreditWizard.step='attendance';
  const preview=element('p','Loading verified session attendance…','credit-wizard-loading');
  content.replaceChildren(creditWizardHeading(),creditWizardSteps('attendance'),preview);
  try{await creditWizardLoadSelected(run);}
  catch(error){
    if(!creditWizardActive(run))return;
    creditWizardReset();
    content.replaceChildren(creditWizardHeading(),creditWizardSteps('choose'));
    const card=creditWizardPanel('Unable to open this session');
    creditWizardNotice(card,error.message,'warning');
    card.append(creditWizardActions(action('Choose another session',()=>creditWizardChooseSession(run),'secondary')));
    content.append(card);
  }
}
// STEP 2/3 — Load current attendance and balances from the server.
async function creditWizardLoadSelected(run) {
  const id=librarianCreditWizard.sessionId;
  if(!id)return creditWizardChooseSession(run);
  const request=++librarianCreditWizard.request;
  const view=await api('sessions/'+encodeURIComponent(id)+'/accounting');
  if(!creditWizardActive(run,request))return;
  if(view.available!==true){
    creditWizardReset();
    content.replaceChildren(creditWizardHeading(),creditWizardSteps('choose'));
    const blocked=creditWizardPanel('Credit processing unavailable');
    creditWizardNotice(blocked,view.reason||'Attendance accounting is disabled. No credits were changed.','warning');
    blocked.append(creditWizardActions(action('Back to completed sessions',()=>creditWizardChooseSession(run),'secondary')));
    content.append(blocked);return;
  }
  if(!view.session||Number(view.session.id)!==id||!Array.isArray(view.learners))
    throw new Error('The selected session details could not be verified.');
  librarianCreditWizard.view=view;
  if(!['attendance','review','result'].includes(librarianCreditWizard.step))librarianCreditWizard.step='attendance';
  creditWizardShowSelected(run);
}
async function creditWizardRefresh(run){
  try{await creditWizardLoadSelected(run);}
  catch(error){
    if(!creditWizardActive(run))return;
    const retryCard=creditWizardPanel('Could not refresh session data');
    creditWizardNotice(retryCard,error.message+' No credit transfer was initiated by this refresh.','warning');
    retryCard.append(creditWizardActions(
      action('Choose another session',()=>creditWizardBackToList(run),'secondary'),
      action('Try again',()=>creditWizardRefresh(run),'button')));
    content.replaceChildren(creditWizardHeading(),creditWizardSteps(librarianCreditWizard.step),retryCard);
  }
}
function creditWizardShowSelected(run) {
  if(!creditWizardActive(run))return;
  const view=librarianCreditWizard.view;
  if(!view)return;
  const step=librarianCreditWizard.step;
  content.replaceChildren(creditWizardHeading(),creditWizardSteps(step),creditWizardSummary(view));
  if(step==='attendance')creditWizardAttendance(run,view);
  else if(step==='review')creditWizardReview(run,view);
  else creditWizardResult(run,view);
}
function creditWizardAttendance(run,view) {
  const card=creditWizardPanel('Step 2 · Confirm actual attendance');
  creditWizardNotice(card,'Mark every linked learner Present or Absent based on actual session participation. Saving attendance does not transfer credits.');
  creditWizardNotice(card,'Attendance is recorded permanently in this workflow. Check your selections before saving.','warning');
  if(view.can_confirm_attendance!==true){
    const list=element('div',undefined,'credit-wizard-review-learners');
    for(const learner of view.learners){
      const row=element('div',undefined,'credit-wizard-review-row');
      const person=element('div',undefined,'credit-wizard-review-person');
      person.append(element('strong',String(learner.requester)),element('span','Attendance has been recorded and is read-only in this workflow.'));
      const status=element('span',String(learner.attendance),'credit-wizard-attendance-status');
      status.dataset.attendance=String(learner.attendance).toLowerCase();row.append(person,status);list.append(row);
    }
    card.append(list,creditWizardActions(
      action('Back',()=>creditWizardBackToList(run),'secondary'),
      action('Next',()=>{librarianCreditWizard.step='review';creditWizardShowSelected(run);},'button')));
    content.append(card);return;
  }
  const form=element('form',undefined,'credit-wizard-attendance-form');
  const decisions=[];
  for(const learner of view.learners) {
    const entry=element('div',undefined,'credit-wizard-learner');
    const who=element('div',undefined,'credit-wizard-learner-info');
    who.append(element('strong',String(learner.requester),'credit-wizard-learner-name'),
      element('span','Linked request · '+String(learner.request_id),'credit-wizard-learner-meta'));
    const field=element('div',undefined,'credit-wizard-attendance-field');
    const select=element('select');
    select.id='credit-wizard-attendance-'+String(learner.participant_id);
    select.required=true;select.add(new Option('Choose attendance',''));
    select.add(new Option('Present','present'));select.add(new Option('Absent','absent'));
    const label=element('label','Attendance');label.htmlFor=select.id;
    field.append(label,select);entry.append(who,field);
    form.append(entry);
    decisions.push({id:learner.participant_id,select});
  }
  const agreement=element('label',undefined,'credit-wizard-acknowledge');
  const checkbox=element('input');checkbox.type='checkbox';checkbox.required=true;
  agreement.append(checkbox,document.createTextNode(' I confirm these Present/Absent decisions reflect actual attendance and understand they cannot be edited here after saving.'));
  const error=element('p',undefined,'form-error');error.setAttribute('role','alert');
  const submit=element('button','Save Attendance & Continue','button');submit.type='submit';
  const back=action('Back',()=>creditWizardBackToList(run),'secondary');
  form.append(agreement,error,creditWizardActions(back,submit));
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(!creditWizardActive(run))return;
    if(!checkbox.checked||decisions.some(x=>!x.select.value)){
      error.textContent='Choose Present or Absent for every learner, then confirm the attendance declaration.';
      return;
    }
    submit.disabled=true;back.disabled=true;checkbox.disabled=true;
    decisions.forEach(x=>{x.select.disabled=true;});
    let attendanceSaved=false;
    try{
      const result=await api('sessions/'+encodeURIComponent(view.session.id)+'/attendance','POST',{
        decisions:decisions.map(x=>({participant_id:x.id,attended:x.select.value==='present'}))
      });
      attendanceSaved=result.saved===true;
      if(!creditWizardActive(run))return;
      librarianCreditWizard.step='review';
      await creditWizardLoadSelected(run);
    }catch(failure){
      if(!creditWizardActive(run))return;
      error.textContent=attendanceSaved
        ?'Attendance was saved, but the refreshed review was unavailable. Use Refresh Attendance, not Save Attendance again. '+failure.message
        :failure.message;
      if(attendanceSaved){
        submit.disabled=true;
        form.append(action('Refresh Attendance',()=>creditWizardRefresh(run),'secondary'));
      }else{
        submit.disabled=false;back.disabled=false;checkbox.disabled=false;
        decisions.forEach(x=>{x.select.disabled=false;});
      }
    }
  });
  card.append(form);
  content.append(card);
}
function creditWizardReview(run,view) {
  const card=creditWizardPanel('Step 3 · Review credit transfer');
  creditWizardNotice(card,'Review recorded attendance, learner balances and the total. Nothing is transferred until you confirm processing.');
  const tiles=element('div',undefined,'credit-wizard-summary-grid');
  for(const [caption,value] of [
    ['Present learners',view.present],
    ['Absent learners',view.absent],
    ['Credits per learner',view.credits_per_attendee],
    ['Total credits to deduct',view.credits_to_transfer],
    ['Total credits Volunteer earns',view.credits_to_transfer],
    ['Volunteer balance before',view.volunteer_balance],
    ['Volunteer balance after',view.volunteer_balance_after]
  ]){
    const tile=element('div',undefined,'credit-wizard-summary-tile');
    tile.append(element('span',caption),element('strong',value==null?'Unavailable':String(value)));
    tiles.append(tile);
  }
  card.append(tiles);
  const list=element('div',undefined,'credit-wizard-review-learners');
  for(const learner of view.learners) {
    const row=element('div',undefined,'credit-wizard-review-row');
    const person=element('div',undefined,'credit-wizard-review-person');
    person.append(element('strong',String(learner.requester)),
      element('span','Balance before: '+(learner.learner_balance==null?'Unavailable':String(learner.learner_balance))+
        ' credits · Credit amount: '+(learner.credit_amount==null?'Unavailable':String(learner.credit_amount))+
        ' · '+(learner.processed?'Already processed':learner.attendance==='Absent'?'No deduction':'Pending')));
    const status=element('span',String(learner.attendance),'credit-wizard-attendance-status');
    status.dataset.attendance=String(learner.attendance).toLowerCase();
    row.append(person,status);list.append(row);
    if(learner.attendance==='Present'&&!learner.processed&&!learner.enough_credits){
      creditWizardNotice(list,'Insufficient or unverified credits for '+String(learner.requester)+'.','warning');
    }
  }
  card.append(list);
  if(Array.isArray(view.warnings))for(const message of view.warnings)creditWizardNotice(card,message,'warning');
  const actions=creditWizardActions();
  const choose=action('Back',()=>{librarianCreditWizard.step='attendance';creditWizardShowSelected(run);},'secondary');
  const refresh=action('Refresh review',()=>creditWizardRefresh(run),'secondary');
  actions.append(choose,refresh);
  if(view.can_process_credits===true){
    const notice=element('div',undefined,'credit-wizard-transfer');
    notice.append(element('h3','Final approval required'));
    notice.append(element('p','The server will debit '+String(view.present)+' Present learner(s) by '+
      String(view.credits_per_attendee)+' credit(s) each, and credit the Volunteer '+
      String(view.credits_to_transfer)+' credit(s). Absent learners are not charged.'));
    const agreement=element('label',undefined,'credit-wizard-acknowledge');
    const checked=element('input');checked.type='checkbox';
    agreement.append(checked,document.createTextNode(' I have verified attendance and balances and authorise this credit transfer.'));
    const error=element('p',undefined,'form-error');error.setAttribute('role','alert');
    const process=action('Confirm & Process Credits',async()=>{
      if(!checked.checked||!creditWizardActive(run))return;
      process.disabled=true;checked.disabled=true;choose.disabled=true;refresh.disabled=true;
      let result;
      try{
        // Never send credit amounts from the browser. The backend recalculates and checks all conditions.
        result=await api('sessions/'+encodeURIComponent(view.session.id)+'/process-credits','POST',{});
        if(!creditWizardActive(run))return;
        librarianCreditWizard.result=result;
        librarianCreditWizard.step='result';
        try{await creditWizardLoadSelected(run);}
        catch(refreshError){
          // A confirmed successful response is still a success; do not invite a second write.
          if(!creditWizardActive(run))return;
          creditWizardShowSelected(run);
          creditWizardNotice(content,'Transfer was processed, but the updated balances could not be reloaded: '+refreshError.message,'warning');
        }
      }catch(failure){
        if(!creditWizardActive(run))return;
        error.textContent=failure.message+'. No successful transfer has been confirmed by this page; refresh the review to check the current settlement status.';
        checked.checked=false;
        process.disabled=true;
        checked.disabled=false;choose.disabled=false;refresh.disabled=false;
      }
    },'button');
    process.disabled=true;
    checked.addEventListener('change',()=>{process.disabled=!checked.checked;});
    notice.append(agreement,error);
    actions.append(process);
    card.append(notice);
  }else if(view.present===0 && view.confirmed===view.learners.length){
    creditWizardNotice(card,'All learners are Absent. No time credits are transferred. You may choose another session.','info');
  }else if(view.learners.length>0 && view.learners.every(x=>x.processed||x.attendance==='Absent') && view.present>0){
    creditWizardNotice(card,'This session has already been processed. Duplicate credits are not permitted.','info');
    const link=element('a','View Transactions','button');
    link.href='#transactions';actions.append(link);
  }else{
    creditWizardNotice(card,'Processing is blocked until all eligibility warnings are resolved.','warning');
  }
  card.append(actions);content.append(card);
}
function creditWizardResult(run,view) {
  const card=creditWizardPanel('Step 4 · Processing result');
  card.classList.add('credit-wizard-result');
  const result=librarianCreditWizard.result;
  if(!result){
    creditWizardNotice(card,'The result of this operation is unavailable. Review current settlement records before trying again.','warning');
    card.append(creditWizardActions(action('Refresh review',()=>{
      librarianCreditWizard.step='review';creditWizardRefresh(run);
    },'secondary')));
  } else {
    const heading=element('div',undefined,'credit-wizard-result-heading');
    heading.append(element('span','✓','credit-wizard-result-check'),
      element('h3',result.already_processed?'Credits were already processed':'Credit processing complete'));
    card.append(heading);
    creditWizardNotice(card,String(result.message));
    const summary=element('div',undefined,'credit-wizard-summary-grid');
    for(const [caption,value] of [
      ['Learners processed',result.processed],
      ['Total time credits',result.total_credits]
    ]){
      const tile=element('div',undefined,'credit-wizard-summary-tile');
      tile.append(element('span',caption),element('strong',value==null?'—':String(value)));
      summary.append(tile);
    }
    card.append(summary);
    if(Array.isArray(result.transactions)&&result.transactions.length){
      card.append(element('h3','Processed transaction records'));
      const transactionList=element('div',undefined,'credit-wizard-review-learners');
      for(const record of result.transactions){
        const row=element('div',undefined,'credit-wizard-review-row');
        const person=element('div',undefined,'credit-wizard-review-person');
        person.append(element('strong',String(record.learner)),element('span','Spent '+String(record.spent_credits)+' · Earned '+String(record.earned_credits)));
        const status=element('span','Processed','credit-wizard-status');status.dataset.status='processed';row.append(person,status);transactionList.append(row);
      }
      card.append(transactionList);
    }
    creditWizardNotice(card,'The transaction history records the debit (Spent) and matching Volunteer credit (Earned) for each eligible attendee. No absent learner is charged.');
    const controls=creditWizardActions(action('Process another session',()=>creditWizardBackToList(run),'secondary'));
    const history=element('a','View Transactions','button');history.href='#transactions';
    controls.append(history);card.append(controls);
  }
  content.append(card);
}
