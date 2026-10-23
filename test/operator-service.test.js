const {test}=require('node:test');
const assert=require('node:assert/strict');
const {makeOperatorAppFixture}=require('../fixtures/operator-app');
const context={personId:12,libraryId:1};
test('decisions resolve non-hardcoded status IDs and reject concurrent second decisions',async()=>{
  const f=makeOperatorAppFixture();
  f.store.state.Statuses.find((s)=>s.status_id===1).status_id=91;
  const results=await Promise.allSettled(['approve','reject'].map((action)=>f.operatorService.decideService(context,2,action,{})));
  assert.equal(results.filter((r)=>r.status==='fulfilled').length,1);
  const failure=results.find((r)=>r.status==='rejected');assert.equal(failure.reason.status,409);
  assert.equal(f.store.state.Services.find((s)=>s.service_id===2).status_id,91);
  assert.deepEqual(f.store.events,['begin','commit','begin','rollback']);
});
test('rejection uses verified Rejected status and changes only status_id',async()=>{
  const f=makeOperatorAppFixture(),before=structuredClone(f.store.state.Services.find((s)=>s.service_id===2));
  await f.operatorService.decideService(context,2,'reject',{});
  assert.deepEqual(f.store.state.Services.find((s)=>s.service_id===2),{...before,status_id:70});
});
for(const scenario of ['missing target','duplicate target','duplicate pending','missing pending','reassigned actor','inconsistent role','missing library','remote service','failed update'])test('service decision rolls back: '+scenario,async()=>{
  const f=makeOperatorAppFixture();
  if(scenario==='missing target')f.store.state.Statuses=f.store.state.Statuses.filter((s)=>s.status_id!==1);
  if(scenario==='duplicate target')f.store.state.Statuses.push({status_id:80,status_name:'APPROVED'});
  if(scenario==='duplicate pending')f.store.state.Statuses.push({status_id:80,status_name:'Pending'});
  if(scenario==='missing pending')f.store.state.Statuses=f.store.state.Statuses.filter((s)=>s.status_id!==40);
  if(scenario==='reassigned actor')f.store.state.Operators[0].library_id=2;
  if(scenario==='inconsistent role')f.store.state.Volunteers.push({volunteer_id:99,person_id:12});
  if(scenario==='missing library')f.store.state.Libraries=f.store.state.Libraries.filter((l)=>l.library_id!==1);
  if(scenario==='failed update')f.store.failInsert('service-decision');
  const before=structuredClone(f.store.state);
  await assert.rejects(f.operatorService.decideService(context,scenario==='remote service'?3:2,'approve',{}));
  assert.deepEqual(f.store.state,before);assert.equal(f.store.events.at(-1),'rollback');
});
