const {test}=require('node:test');
const assert=require('node:assert/strict');
const {makeVolunteerAppFixture}=require('../fixtures/volunteer-app');
const context={personId:11,libraryId:null};
const offering=(extra={})=>({library_id:2,service_name:'New learning service',description:'An educational service',category_id:1,time_credit:2,note:'Optional note',...extra});
test('offering resolves the correct membership and Pending ID and fits the verified date column',async()=>{
  const f=makeVolunteerAppFixture(),before=structuredClone(f.store.state);
  const result=await f.volunteerService.offerService(context,offering());
  const row=f.store.state.Services.find((s)=>s.service_id===result.id);
  assert.equal(row.vlid,3);assert.equal(row.status_id,40);assert.equal(row.time_credit,2);assert.match(row.created_at,/^\d{4}-\d{2}-\d{2}$/);assert(row.created_at.length<=15);
  for(const table of ['Transactions','Volunteers_libraries','Libraryusers_libraries','Online_sessions','Service_requests','Statuses'])assert.deepEqual(f.store.state[table],before[table]);
});
test('concurrent identical offerings create one service and a safe conflict, with rollback',async()=>{
  const f=makeVolunteerAppFixture(),before=f.store.state.Services.length;
  const results=await Promise.allSettled([1,2].map(()=>f.volunteerService.offerService(context,offering())));
  assert.equal(results.filter((r)=>r.status==='fulfilled').length,1);assert.equal(results.find((r)=>r.status==='rejected').reason.status,409);
  assert.equal(f.store.state.Services.length,before+1);assert.equal(f.store.events.at(-1),'rollback');
});
for(const [name,mutate,body] of [
  ['unregistered library',()=>{},offering({library_id:3})],
  ['missing category',()=>{},offering({category_id:999})],
  ['missing Pending status',(s)=>{s.Statuses=s.Statuses.filter((r)=>r.status_id!==40);},offering()],
  ['ambiguous Pending status',(s)=>s.Statuses.push({status_id:90,status_name:'pending'}),offering()],
  ['duplicate membership',(s)=>s.Volunteers_libraries.push({vlid:90,volunteer_id:11,library_id:2}),offering()],
  ['revoked target membership',(s)=>{s.Volunteers_libraries=s.Volunteers_libraries.filter((r)=>r.vlid!==3);},offering()],
  ['missing all memberships',(s)=>{s.Volunteers_libraries=s.Volunteers_libraries.filter((r)=>r.volunteer_id!==11);},offering()],
  ['inconsistent actor role',(s)=>s.Operators.push({operator_id:90,person_id:11,library_id:1}),offering()],
])test('offering fails safely: '+name,async()=>{
  const f=makeVolunteerAppFixture();mutate(f.store.state);const before=structuredClone(f.store.state);
  await assert.rejects(f.volunteerService.offerService(context,body));assert.deepEqual(f.store.state,before);assert.equal(f.store.events.at(-1),'rollback');
});
test('an offering failure after INSERT rolls back the complete operation',async()=>{
  const f=makeVolunteerAppFixture(),before=structuredClone(f.store.state);f.store.failInsert('offer-after-insert');
  await assert.rejects(f.volunteerService.offerService(context,offering()));assert.deepEqual(f.store.state,before);assert.equal(f.store.events.at(-1),'rollback');
});
test('approval/rejection change only owned eligible request statuses, not notes or credits',async()=>{
  const f=makeVolunteerAppFixture(),before=structuredClone(f.store.state);
  await f.volunteerService.decideRequest(context,3,'approve',{});await f.volunteerService.decideRequest(context,5,'reject',{});
  assert.deepEqual(f.store.state.Service_requests.find((r)=>r.request_id===3),{...before.Service_requests.find((r)=>r.request_id===3),status_id:1});
  assert.deepEqual(f.store.state.Service_requests.find((r)=>r.request_id===5),{...before.Service_requests.find((r)=>r.request_id===5),status_id:70});
  for(const table of ['Services','Transactions','Volunteers_libraries','Libraryusers_libraries','Online_sessions'])assert.deepEqual(f.store.state[table],before[table]);
});
test('concurrent decisions have exactly one winner and use database status IDs',async()=>{
  const f=makeVolunteerAppFixture();f.store.state.Statuses.find((s)=>s.status_id===1).status_id=92;f.store.state.Services.find((s)=>s.service_id===1).status_id=92;
  const result=await Promise.allSettled(['approve','reject'].map((action)=>f.volunteerService.decideRequest(context,3,action,{})));
  assert.equal(result.filter((r)=>r.status==='fulfilled').length,1);assert.equal(result.find((r)=>r.status==='rejected').reason.status,409);assert.equal(f.store.state.Service_requests.find((r)=>r.request_id===3).status_id,92);
});
for(const [name,id,mutate] of [
  ['other Volunteer same library',6,()=>{}],['other Volunteer other library',2,()=>{}],['requester cross-library mismatch',4,()=>{}],
  ['unapproved service',7,()=>{}],['already decided request',1,()=>{}],['nonexistent request',999,()=>{}],
  ['revoked owner membership',5,(s)=>{s.Volunteers_libraries=s.Volunteers_libraries.filter((m)=>m.vlid!==3);}],
  ['revoked requester membership',3,(s)=>{s.Libraryusers_libraries=s.Libraryusers_libraries.filter((m)=>m.llid!==1);}],
  ['ambiguous requester membership',3,(s)=>s.Libraryusers_libraries.push({llid:99,luid:10,library_id:1})],
  ['invalid requester role',3,(s)=>{s.Persons.find((p)=>p.person_id===10).role='Volunteer';}],
  ['ambiguous Approved status',3,(s)=>s.Statuses.push({status_id:99,status_name:' APPROVED '})],
  ['missing Rejected status',3,(s)=>{s.Statuses=s.Statuses.filter((r)=>r.status_id!==70);}],
])test('request decision fails safely: '+name,async()=>{
  const f=makeVolunteerAppFixture();mutate(f.store.state);const before=structuredClone(f.store.state);
  await assert.rejects(f.volunteerService.decideRequest(context,id,'reject',{}));assert.deepEqual(f.store.state,before);assert.equal(f.store.events.at(-1),'rollback');
});
test('request update failure rolls back and selected-library constraints cannot be bypassed',async()=>{
  const f=makeVolunteerAppFixture(),before=structuredClone(f.store.state);f.store.failInsert('request-decision');
  await assert.rejects(f.volunteerService.decideRequest(context,3,'approve',{}));assert.deepEqual(f.store.state,before);
  await assert.rejects(f.volunteerService.decideRequest({...context,libraryId:1},5,'approve',{}),(e)=>e.status===404);
});
