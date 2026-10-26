const {test}=require('node:test');const assert=require('node:assert/strict');
const {makeLibraryUserAppFixture}=require('../fixtures/library-user-app');
const context={personId:10,libraryId:null},request=(extra={})=>({service_id:9,request_reason:'Please help with digital learning',...extra});
test('a request uses the authenticated luid, actual Pending ID and a date fitting varchar(15), without credit changes',async()=>{
  const f=makeLibraryUserAppFixture(),before=structuredClone(f.store.state),result=await f.libraryUserService.requestService(context,request());
  const row=f.store.state.Service_requests.find((r)=>r.request_id===result.id);assert.equal(row.luid,10);assert.equal(row.service_id,9);assert.equal(row.status_id,3);assert.equal(result.library_id,1);assert.match(row.request_date,/^\d{4}-\d{2}-\d{2}$/);assert(row.request_date.length<=15);assert.equal(row.note,null);
  for(const table of ['Transactions','Libraryusers_libraries','Volunteers_libraries','Services','Online_sessions'])assert.deepEqual(f.store.state[table],before[table]);
});
test('concurrent submissions and retries create one Pending request even with different reasons',async()=>{
  const f=makeLibraryUserAppFixture(),count=f.store.state.Service_requests.length;
  const result=await Promise.allSettled([request(),request({request_reason:'A different reason'})].map((body)=>f.libraryUserService.requestService(context,body)));
  assert.equal(result.filter((r)=>r.status==='fulfilled').length,1);assert.equal(result.find((r)=>r.status==='rejected').reason.status,409);assert.equal(f.store.state.Service_requests.length,count+1);assert.equal(f.store.events.at(-1),'rollback');
});
test('an exclusively Rejected request can be retried, but Pending, Approved and unreviewed histories block duplicates',async()=>{
  const f=makeLibraryUserAppFixture(),result=await f.libraryUserService.requestService(context,request({service_id:10}));assert.equal(f.store.state.Service_requests.find((r)=>r.request_id===result.id).status_id,3);
  for(const id of [1,4,10])await assert.rejects(f.libraryUserService.requestService(context,request({service_id:id})),(error)=>error.status===409);
  f.store.state.Service_requests.push({request_id:99,service_id:9,luid:10,status_id:null});
  await assert.rejects(f.libraryUserService.requestService(context,request()),/unreviewed status/);
});
test('request creation rejects remapped Approved and Pending IDs',async()=>{
  const f=makeLibraryUserAppFixture();f.store.state.Statuses.find((s)=>s.status_id===4).status_id=91;f.store.state.Statuses.find((s)=>s.status_id===3).status_id=92;f.store.state.Services.find((s)=>s.service_id===9).status_id=91;
  const before=structuredClone(f.store.state);await assert.rejects(f.libraryUserService.requestService(context,request()),e=>e.status===409);assert.deepEqual(f.store.state,before);
});
for(const [name,mutate,body]of [
  ['Pending service',()=>{},request({service_id:2})],['Rejected service',()=>{},request({service_id:6})],['unregistered library',()=>{},request({service_id:8})],['missing service',()=>{},request({service_id:999})],
  ['membership revoked',(s)=>{s.Libraryusers_libraries=s.Libraryusers_libraries.filter((m)=>m.llid!==1);},request()],
  ['all memberships revoked',(s)=>{s.Libraryusers_libraries=s.Libraryusers_libraries.filter((m)=>m.luid!==10);},request()],
  ['duplicate membership',(s)=>s.Libraryusers_libraries.push({llid:99,luid:10,library_id:1}),request()],
  ['invalid actor role',(s)=>{s.Persons.find((p)=>p.person_id===10).role='Volunteer';},request()],
  ['inconsistent role record',(s)=>s.Volunteers.push({volunteer_id:99,person_id:10}),request()],
  ['invalid service owner',(s)=>{s.Persons.find((p)=>p.person_id===11).role='Operator';},request()],
  ['missing Pending',(s)=>{s.Statuses=s.Statuses.filter((r)=>r.status_id!==3);},request()],
  ['ambiguous Pending',(s)=>s.Statuses.push({status_id:99,status_name:'PENDING'}),request()],
  ['missing Approved',(s)=>{s.Statuses=s.Statuses.filter((r)=>r.status_id!==4);},request()],
  ['ambiguous Approved',(s)=>s.Statuses.push({status_id:99,status_name:' Approved '}),request()],
  ['ambiguous Rejected retry',(s)=>s.Statuses.push({status_id:99,status_name:'Rejected'}),request({service_id:10})],
])test('request creation fails safely: '+name,async()=>{
  const f=makeLibraryUserAppFixture();mutate(f.store.state);const before=structuredClone(f.store.state);
  await assert.rejects(f.libraryUserService.requestService(context,body));assert.deepEqual(f.store.state,before);assert.equal(f.store.events.at(-1),'rollback');
});
test('post-INSERT failure rolls back all changes and selected-library restrictions apply inside the transaction',async()=>{
  const f=makeLibraryUserAppFixture(),before=structuredClone(f.store.state);f.store.failInsert('request-after-insert');
  await assert.rejects(f.libraryUserService.requestService(context,request()));assert.deepEqual(f.store.state,before);
  await assert.rejects(f.libraryUserService.requestService({...context,libraryId:2},request()),(error)=>error.status===404);
});
