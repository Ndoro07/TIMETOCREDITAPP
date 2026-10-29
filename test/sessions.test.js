const {test}=require('node:test');const assert=require('node:assert/strict');const {once}=require('node:events');
const {makeSessionAppFixture,plan,CLOCK}=require('../fixtures/session-app');
const {createSessionRepository}=require('../backend/sessions/repository');
const {createApp}=require('../backend/app');const {PASSWORD}=require('../fixtures/write-store');
const {stageReport}=require('../fixtures/schema-stages');
const {civilDate,minutes,meetingLink,schedulePlan,joinWindow,joinTiming,JOIN_EARLY_MINUTES,timeChoices}=require('../backend/sessions/validation');
const list=(f,role,personId,libraryId=null,options={})=>f.sessionRepository.list({role,personId,libraryId},{page:1,pageSize:20,...options});
test('one existing session links multiple approved requests without claiming attendance',async()=>{
  const f=makeSessionAppFixture(),result=await list(f,'Volunteer',11,1,{id:1});
  assert.equal(result.total,1);assert.equal(result.rows[0].linked_requests,2);assert.equal(result.rows[0].status_name,'Scheduled');
  assert(!Object.hasOwn(result.rows[0],'participants'));assert(!Object.hasOwn(result.rows[0],'outcome'));assert.match(result.rows[0].participation_note,/not verified attendance/);
  assert.equal(result.rows[0].meeting_link,'https://meet.example.org/session-1');assert(!JSON.stringify(result).includes('request_reason'));
});
test('SQL-scoped lists, counts, details and filters isolate all four roles',async()=>{
  const f=makeSessionAppFixture();
  for(const [role,personId,libraryId,ids] of [['Admin',5,1,[4,3,1]],['Admin',6,2,[2]],['Operator',12,1,[4,3,1]],['Operator',15,2,[2]],['Volunteer',11,1,[3,1]],['Volunteer',11,2,[2]],['Volunteer',14,1,[4]],['Library User',10,1,[4,1]],['Library User',10,2,[2]],['Library User',16,1,[3,1]]]){
    const result=await list(f,role,personId,libraryId);assert.deepEqual(result.rows.map(r=>r.id),ids);assert.equal(result.total,ids.length);
    assert(!result.rows.some(r=>r.id===99));
    if(['Admin','Operator'].includes(role))assert(!JSON.stringify(result).includes('https://'));
    for(const deniedId of [99,100,libraryId===1?2:1])assert.equal((await list(f,role,personId,libraryId,{id:deniedId})).total,0);
  }
  assert.equal((await list(f,'Operator',12,2)).total,0); // SQL checks the actual Operators assignment.
  assert.equal((await list(f,'Admin',5,2)).total,0);
  assert.equal((await list(f,'Library User',10,1,{id:3})).total,0);
  assert.equal((await list(f,'Volunteer',11,1,{search:'group',status:'Scheduled',dateFrom:'2030-01-02',dateTo:'2030-01-02'})).total,1);
  assert.equal((await list(f,'Volunteer',11,1,{search:"'; DROP TABLE Persons;--"})).total,0);
  const page=await list(f,'Admin',5,1,{page:2,pageSize:1});assert.deepEqual(page.rows.map(r=>r.id),[3]);assert.equal(page.total,3);
  for(const options of [{dateFrom:'not a date'},{dateTo:'2030-02-30'},{dateFrom:'2030-01-03',dateTo:'2030-01-01'}])await assert.rejects(list(f,'Admin',5,1,options),e=>e.status===400);
});
test('session summaries count the same verified records as each role list',async()=>{
  const f=makeSessionAppFixture();
  for(const context of [{role:'Admin',personId:5,libraryId:1},{role:'Operator',personId:15,libraryId:2},{role:'Library User',personId:10,libraryId:1}]){
    const summary=await f.sessionRepository.summary(context),records=await f.sessionRepository.list(context,{page:1,pageSize:20});
    assert.equal(summary.available,true);assert.equal(summary.total,records.total);assert.deepEqual(summary.byStatus,[{label:'Scheduled',value:records.total}]);
  }
});
const corruptions={
 'NULL request':s=>s.Session_participants[0].request_id=null,
 'missing request service':s=>s.Service_requests.find(r=>r.request_id===1).service_id=null,
 'changed request service':s=>s.Service_requests.find(r=>r.request_id===1).service_id=9,
 'duplicate request bridge':s=>s.Session_participants.push({...s.Session_participants[0],participant_id:100}),
 'different service, same library':s=>s.Session_participants.push({participant_id:100,request_id:9,session_id:1}),
 'different library binding':s=>s.Session_participants.push({participant_id:100,request_id:5,session_id:1}),
 'pending request':s=>s.Service_requests.find(r=>r.request_id===20).status_id=3,
 'rejected request':s=>s.Service_requests.find(r=>r.request_id===20).status_id=5,
 'unapproved service':s=>s.Services.find(r=>r.service_id===1).status_id=3,
 'missing local membership':s=>s.Libraryusers_libraries=s.Libraryusers_libraries.filter(m=>m.llid!==4),
 'duplicate local membership':s=>s.Libraryusers_libraries.push({...s.Libraryusers_libraries.find(m=>m.llid===4),llid:100}),
 'removed Volunteer membership':s=>s.Volunteers_libraries=s.Volunteers_libraries.filter(m=>m.vlid!==1),
 'duplicate Volunteer registration':s=>s.Volunteers_libraries.push({...s.Volunteers_libraries.find(m=>m.vlid===1),vlid:100}),
 'learner role changed':s=>s.Persons.find(p=>p.person_id===16).role='Volunteer',
 'Volunteer role changed':s=>s.Persons.find(p=>p.person_id===11).role='Admin',
 'learner conflicting role record':s=>s.Operators.push({operator_id:100,person_id:16,library_id:1}),
 'ambiguous approved status':s=>s.Statuses.push({status_id:100,status_name:'APPROVED'}),
};
for(const [name,mutate]of Object.entries(corruptions))test('whole session denied for every role when '+name,async()=>{
  const f=makeSessionAppFixture();mutate(f.store.state);
  for(const [role,personId]of [['Admin',5],['Operator',12],['Volunteer',11],['Library User',10]])assert.equal((await list(f,role,personId,1,{id:1})).total,0);
});
test('meeting links require ownership, a unique active status, safe URL and actual join window',async()=>{
  const f=makeSessionAppFixture(),session=f.store.state.Online_sessions.find(s=>s.session_id===1);
  assert.equal((await list(f,'Library User',10,1,{id:1})).rows[0].join_available,true);
  for(const patch of [{status_id:6},{status_id:7},{status_id:4},{session_date:'tomorrow'},{start_time:'09:00'},{end_time:'11:00'},{join_link:'javascript:alert(1)'},{join_link:'http://meet.example.org'}]){
    const before={...session};Object.assign(session,patch);const row=(await list(f,'Library User',10,1,{id:1})).rows[0];assert.equal(row.join_available,false);assert(!row.meeting_link);Object.assign(session,before);
  }
  f.observed.clock=new Date('2030-01-02T07:00:00Z');assert.equal((await list(f,'Library User',10,1,{id:1})).rows[0].join_available,false);
  f.observed.clock=CLOCK;f.store.state.Statuses.push({status_id:100,status_name:' scheduled '});assert.equal((await list(f,'Library User',10,1,{id:1})).rows[0].join_available,false);
});
test('actual Timeslots and own approved unassigned requests drive read-only multi-request planning',async()=>{
  const f=makeSessionAppFixture(),context={role:'Volunteer',personId:11,libraryId:1},before=structuredClone(f.store.state);
  const options=await f.sessionRepository.planningOptions(context);
  assert.deepEqual(options.requests.map(r=>r.request_id),[21,22]);assert.deepEqual(options.timeslots.map(s=>s.slot_id),[1,2,3,4]);
  const result=await f.sessionRepository.validatePlan(context,plan());assert.equal(result.saved,false);assert.equal(result.valid,true);assert.equal(result.linked_requests,2);assert.equal(result.plan.start_time,'10:00');
  await Promise.all(Array.from({length:8},()=>f.sessionRepository.validatePlan(context,plan()))); // Validation reserves nothing.
  assert.deepEqual(f.store.state,before);assert.equal(f.observed.events.at(-1),'commit');
  for(const body of [plan({service_id:4}),plan({request_ids:[1]}),plan({request_ids:[21,9]}),plan({request_ids:[21,5]}),plan({library_id:2})])await assert.rejects(f.sessionRepository.validatePlan(context,body),e=>[403,404].includes(e.status));
  for(const requestStatus of [40,70]){f.store.state.Service_requests.find(r=>r.request_id===21).status_id=requestStatus;await assert.rejects(f.sessionRepository.validatePlan(context,plan()),e=>e.status===404);}
});
test('schema guard revalidates stage inside the same read transaction and closes on drift',async()=>{
  // A complete older stage has no session capability; no bridge SQL may run.
  for(const stage of ['baseline-v1','session-mvp-v1']){
    const repo=createSessionRepository({inspect:async()=>stageReport(stage),query:async()=>assert.fail('wrong stage must never read bridge')});assert.equal((await repo.list({role:'Admin',personId:5,libraryId:1})).available,false);
  }
  // Inspection first sees desktop; the same-transaction guard then observes drift.
  for(const recognized of [true,false]){
    const f=makeSessionAppFixture();f.observed.beforeSchemaRead=()=>{
      if(recognized)f.observed.report=stageReport('baseline-v1');else f.observed.report.columns[0].max_length++;
    };
    await assert.rejects(list(f,'Admin',5,1),e=>e.status===503);
    assert.equal(f.observed.events.at(-1),'rollback');assert.equal(f.observed.calls.length,0);
  }
});
test('date, time, URL and payload validation reject malformed or invented values',()=>{
  assert.equal(civilDate('2030-02-30'),null);assert.equal(civilDate('0000-01-01'),null);assert.equal(minutes('6:00 PM'),1080);assert.equal(minutes('18:00:00'),1080);assert.equal(minutes('18:00:01'),null);
  for(const link of ['javascript:alert(1)','http://meet.example.org','https://user:pass@meet.example.org','https://127.0.0.1/','https://[::1]/','https://localhost/','https://private.local/','https://meet.example.org:444/','https://meet.example.org/\n','https://meet.example.org\\evil'])assert.equal(meetingLink(link),null);
  const slots=[{slot_id:1,timeslot:'10:00'},{slot_id:3,timeslot:'12:00'},{slot_id:4,timeslot:'18:00'},{slot_id:5,timeslot:'09:00'}];
  for(const patch of [{request_ids:[]},{request_ids:[21,21]},{request_ids:['bad']},{request_ids:Array(101).fill(21)},{session_date:'2020-01-01'},{session_date:'2030-02-30'},{start_slot_id:999},{start_slot_id:5},{end_slot_id:1},{end_slot_id:3,start_slot_id:4},{join_link:'data:text/html,evil'},{platform:''},{session_title:'a'.repeat(151)},{note:'a'.repeat(301)},{volunteer_id:11},{vlid:1},{status_id:1}])assert.throws(()=>schedulePlan(plan(patch),slots,CLOCK),e=>e.status===400);
  assert.equal(joinWindow({session_date:'2030-01-02',start_time:'11:00',end_time:'12:00'},CLOCK),true);assert.equal(timeChoices(slots).length,3);
  assert.equal(timeChoices([{slot_id:90,timeslot:'10:00           AM'},{slot_id:91,timeslot:'10:00\n'}]).length,0);
});
async function setup(t){
  const f=makeSessionAppFixture(),server=createApp({...f,repository:f.identityRepository,sessionSecret:'milestone-two-test-session-secret-over-32-chars',logger:{error(){}}}).listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
  const base=`http://127.0.0.1:${server.address().port}`;
  function client(){let cookie='',token='';return{
    async request(route,method='GET',body,csrf=token){const r=await fetch(base+route,{redirect:'manual',method,headers:{Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body)});if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return r;},
    async login(username){token=(await(await this.request('/api/session')).json()).csrfToken;assert.equal((await this.request('/login','POST',{username,password:PASSWORD})).status,200);token=(await(await this.request('/api/session')).json()).csrfToken;},
  };}return {...f,client};
}
test('four-role API protection, safe redirects, CSRF and closed writers preserve every record',async t=>{
  const f=await setup(t),before=structuredClone(f.store.state);
  for(const [username,route]of [['alex','admin'],['librarian','operator'],['tutor','volunteer'],['shared','library-user']]){
    const c=f.client();await c.login(username);const prefix='/api/'+route;
    const response=await c.request(prefix+'/sessions');assert.equal(response.status,200);assert.equal((await response.json()).available,true);
    assert.equal((await c.request(prefix+'/sessions/99')).status,404);assert.equal((await c.request(prefix+'/sessions?libraryId=3')).status,403);
    for(const [method,path]of [['POST','/sessions'],['PUT','/sessions/1'],['DELETE','/sessions/1']])assert.equal((await c.request(prefix+path,method,plan())).status,405);
    if(route==='library-user'){
      const join=await c.request(prefix+'/sessions/1/join');assert.equal(join.status,302);assert.equal(join.headers.get('location'),'https://meet.example.org/session-1');assert.equal(join.headers.get('cache-control'),'no-store');
      assert.equal((await c.request(prefix+'/sessions/3/join')).status,404);assert.equal((await c.request(prefix+'/sessions/2/join?libraryId=1')).status,404);
      f.observed.clock=new Date('2030-01-02T10:00:00Z');assert.equal((await c.request(prefix+'/sessions/1/join')).status,409);f.observed.clock=CLOCK;
    }
    if(route==='volunteer'){
      assert.equal((await c.request(prefix+'/session-scheduling/validate','POST',plan(),'wrong')).status,403);
      const valid=await c.request(prefix+'/session-scheduling/validate','POST',plan());assert.equal(valid.status,200);assert.equal((await valid.json()).saved,false);
      const concurrent=await Promise.all(Array.from({length:6},()=>c.request(prefix+'/sessions','POST',plan())));assert(concurrent.every(r=>r.status===405));
    }
  }
  const anon=f.client();assert.equal((await anon.request('/api/library-user/sessions/1/join')).status,401);
  assert.equal((await anon.request('/api/volunteer/session-scheduling/validate','POST',plan())).status,401);
  const wrongRole=f.client();await wrongRole.login('librarian');assert.equal((await wrongRole.request('/api/volunteer/session-scheduling/validate','POST',plan())).status,403);
  assert.deepEqual(f.store.state,before);assert(!f.store.events.includes('begin')); // No write transaction even starts.
});
test('membership and approval changes after listing revoke direct join access immediately',async t=>{
  const f=await setup(t),c=f.client();await c.login('shared');
  assert.equal((await c.request('/api/library-user/sessions/1')).status,200);
  f.store.state.Service_requests.find(r=>r.request_id===1).status_id=5;
  assert.equal((await c.request('/api/library-user/sessions/1/join')).status,404);
  f.store.state.Service_requests.find(r=>r.request_id===1).status_id=4;
  f.store.state.Libraryusers_libraries=f.store.state.Libraryusers_libraries.filter(m=>m.llid!==1);
  assert.equal((await c.request('/api/library-user/sessions/1/join')).status,404);
  assert.equal((await c.request('/api/library-user/sessions/1/join?libraryId=1')).status,403);
  assert.equal((await c.request('/api/library-user/sessions/2/join?libraryId=2')).status,302); // Other registered library remains usable.
});

test('read-only group-session preview denies a Volunteer overlap and permits adjacent times',async()=>{
 const f=makeSessionAppFixture(),context={role:'Volunteer',personId:11,libraryId:1};
 const session=f.store.state.Online_sessions.find(s=>s.session_id===1);
 session.session_date='2030-01-03';session.start_time='11:00';session.end_time='12:00';
 const before=structuredClone(f.store.state);
 await assert.rejects(f.sessionRepository.validatePlan(context,plan()),e=>e.status===409&&/overlapping linked session/.test(e.message));
 assert.deepEqual(f.store.state,before);
 session.start_time='12:00';session.end_time='13:00';
 const result=await f.sessionRepository.validatePlan(context,plan());
 assert.equal(result.valid,true);assert.equal(result.saved,false);assert.equal(result.previewOnly,true);
 assert.equal(result.conflictScope,'currently linked sessions');
 assert.equal(result.linked_requests,2);
 assert.equal(result.writingEnabled,false);
 assert.deepEqual(f.store.state,{...before,Online_sessions:before.Online_sessions.map(s=>s.session_id!==1?s:{...s,start_time:'12:00',end_time:'13:00'})});
});
test('read-only group preview also detects a selected learner collision across Volunteers',async()=>{
 const f=makeSessionAppFixture(),context={role:'Volunteer',personId:11,libraryId:1};
 const learner=f.store.state.Service_requests.find(r=>r.request_id===21).luid;
 const ownedService=f.store.state.Services.find(s=>s.service_id===1);
 const owner=f.store.state.Volunteers_libraries.find(m=>m.vlid===ownedService.vlid);
 const foreignService=f.store.state.Services.find(s=>f.store.state.Volunteers_libraries.some(m=>
   m.vlid===s.vlid&&m.volunteer_id!==owner.volunteer_id));
 assert(foreignService,'fixture requires a service owned by a different Volunteer');
 const foreignSession=f.store.state.Online_sessions.find(s=>s.session_id===4);
 foreignSession.session_date='2030-01-03';foreignSession.start_time='11:00';foreignSession.end_time='12:00';
 f.store.state.Service_requests.push({request_id:250,service_id:foreignService.service_id,luid:learner,status_id:4,request_reason:'Other tutor'});
 f.store.state.Session_participants.push({participant_id:250,request_id:250,session_id:4});
 const before=structuredClone(f.store.state);
 await assert.rejects(f.sessionRepository.validatePlan(context,plan()),e=>e.status===409&&/overlapping linked session/.test(e.message));
 assert.deepEqual(f.store.state,before);
});
test('group-session preview blocks ambiguous existing intervals without disclosing other people',async()=>{
 const f=makeSessionAppFixture(),context={role:'Volunteer',personId:11,libraryId:1};
 f.store.state.Online_sessions.find(s=>s.session_id===1).session_date='unreviewed';
 await assert.rejects(f.sessionRepository.validatePlan(context,plan()),e=>e.status===409&&/unclear schedule/.test(e.message)&&!/learner|request 21/.test(e.message));
});
test('linked-session preview checks are pure and reject malformed evidence',()=>{
 const {checkLinkedSessionConflicts}=require('../backend/sessions/validation');
 const base={session_date:'2030-01-03',start_time:'10:00',end_time:'12:00'};
 const row=(start_time,end_time,session_date='2030-01-03')=>({session_date,start_time,end_time});
 assert.doesNotThrow(()=>checkLinkedSessionConflicts(base,[row('12:00','13:00'),row('10:00','12:00','2030-01-04')]));
 assert.throws(()=>checkLinkedSessionConflicts(base,[row('11:00','12:00')]),e=>e.status===409);
 assert.throws(()=>checkLinkedSessionConflicts(base,[row('tomorrow','13:00')]),e=>e.status===409);
 assert.throws(()=>checkLinkedSessionConflicts(base,[row('11:00','10:00')]),e=>e.status===409);
 assert.throws(()=>checkLinkedSessionConflicts(base,null),e=>e.status===409);
});


test('join opens ten minutes early and closes at the session end, in South African time',async()=>{
  const f=makeSessionAppFixture(),session={session_date:'2030-01-02',start_time:'11:00',end_time:'12:00'};
  assert.equal(JOIN_EARLY_MINUTES,10);
  for(const [instant,state] of [
    ['2030-01-02T08:49:59Z','upcoming'],
    ['2030-01-02T08:50:00Z','open'],
    ['2030-01-02T09:00:00Z','open'],
    ['2030-01-02T09:59:59Z','open'],
    ['2030-01-02T10:00:00Z','ended']
  ]){
    const at=new Date(instant);
    assert.equal(joinTiming(session,at),state);
    assert.equal(joinWindow(session,at),state==='open');
    f.observed.clock=at;
    const [row]=(await list(f,'Library User',10,1,{id:1})).rows;
    assert.equal(row.join_state,state);
    assert.equal(row.join_available,state==='open');
    assert.equal(Object.hasOwn(row,'meeting_link'),state==='open');
    if(state==='upcoming')assert.match(row.link_note,/10 minutes/);
    if(state==='ended')assert.match(row.link_note,/ended/);
  }
  // The same member cannot use the API redirect before opening or after end.
  f.observed.clock=new Date('2030-01-02T08:50:00Z');
  f.store.state.Online_sessions.find(row=>row.session_id===1).status_id=6;
  const closed=(await list(f,'Library User',10,1,{id:1})).rows[0];
  assert.equal(closed.join_available,false);
  assert.equal(closed.join_state,'completed');
  assert.match(closed.link_note,/attendance is handled separately/);
  assert(!Object.hasOwn(closed,'meeting_link'));
  f.store.state.Online_sessions.find(row=>row.session_id===1).status_id=7;
  const cancelled=(await list(f,'Library User',10,1,{id:1})).rows[0];
  assert.equal(cancelled.join_state,'cancelled');
  assert.equal(cancelled.join_available,false);
  assert(!cancelled.meeting_link);
});
