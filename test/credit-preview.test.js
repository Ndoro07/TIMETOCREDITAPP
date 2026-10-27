'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createCreditPreviewService,normalizeTypes,CREDIT_PREVIEW_SQL}=require('../backend/sessions/credit-preview');
const context={role:'Operator',personId:12,libraryId:1};
const session=()=>({id:42,session_title:'Computing class',session_date:'2026-10-21',status_id:6,service_id:5,library_id:1,library_name:'East London Central Library',linked_requests:2});
const learners=()=>[
  {participant_id:201,request_id:21,requester:'First Learner',service_id:5,library_id:1,luid:10,llid:11,vlid:12,service_credits:2,learner_balance:5,volunteer_balance:4},
  {participant_id:202,request_id:22,requester:'Second Learner',service_id:5,library_id:1,luid:20,llid:21,vlid:12,service_credits:2,learner_balance:1,volunteer_balance:4},
];
const types=()=>[{ttid:1,type_name:'Earned'},{ttid:2,type_name:'Spent'}];
function make({sessions=[session()],participants=learners(),transactionTypes=types()}={}){
  const calls=[];
  const service=createCreditPreviewService({query:async(sql,params,options)=>{
    calls.push({sql,params,options});return [sessions,participants,transactionTypes];
  }});
  return {service,calls};
}
test('read-only credit preview for Completed session uses original Earned/Spent IDs and shows linked learners',async()=>{
  const f=make(),response=await f.service.preview(context,42);
  assert.equal(response.preview_only,true);
  assert.equal(response.can_confirm_attendance,false);
  assert.equal(response.can_process_credits,false);
  assert.equal(response.earned_type_id,1);
  assert.equal(response.spent_type_id,2);
  assert.equal(response.maximum_potential_earned,4);
  assert.equal(response.service_credits,2);
  assert.equal(response.current_volunteer_balance,4);
  assert.equal(response.learners[0].enough_credits,true);
  assert.equal(response.learners[1].enough_credits,false);
  assert.equal(response.learners[0].attendance,'Not confirmed');
  assert(f.calls[0].sql.includes('FROM valid_links vl'));
  assert(f.calls[0].sql.includes('JOIN authorized a'));
  assert(!/\b(INSERT|UPDATE|DELETE|MERGE|ALTER|DROP|CREATE)\b/i.test(f.calls[0].sql));
  assert.deepEqual(f.calls[0].params,{personId:12,libraryId:1,role:'Operator',sessionId:42});
  assert.equal(f.calls[0].options.serializable,true);
  assert.equal(f.calls[0].options.requiredStage,'desktop-participants-v1');
});
test('credit preview is denied to other roles before reading any data',async()=>{
  const f=make();
  for(const role of ['Volunteer','Library User','Admin']){
    await assert.rejects(f.service.preview({...context,role},42),{status:403});
  }
  await assert.rejects(f.service.preview(context,0),{status:400});
  assert.equal(f.calls.length,0);
});
for(const [scenario,data,status] of [
  ['wrong library',{sessions:[{...session(),library_id:2}]},404],
  ['missing session',{sessions:[]},404],
  ['not completed',{sessions:[{...session(),status_id:1}]},409],
  ['duplicate participant',{participants:[learners()[0],learners()[0]]},409],
  ['missing linked learner',{participants:[learners()[0]]},409],
  ['different service',{participants:[learners()[0],{...learners()[1],service_id:9}]},409],
])test('credit preview refuses '+scenario,async()=>{
  const f=make(data);await assert.rejects(f.service.preview(context,42),{status});
});
test('missing transaction types does not invent IDs or offer processing',async()=>{
  const f=make({transactionTypes:[]}),preview=await f.service.preview(context,42);
  assert.equal(preview.earned_type_id,null);
  assert.equal(preview.spent_type_id,null);
  assert.equal(preview.can_process_credits,false);
  assert(preview.warnings.some(w=>w.includes('Transaction types')));
});
test('credit preview rejects duplicate or mislabeled transaction reference rows',()=>{
  assert.equal(normalizeTypes(types()).ready,true);
  for(const rows of [
    [{ttid:1,type_name:'Spent'},{ttid:2,type_name:'Earned'}],
    [...types(),{ttid:3,type_name:'Earned'}],
    [{ttid:1,type_name:'Earned'}]
  ])assert.equal(normalizeTypes(rows).ready,false);
});
test('inconsistent or null credit values cannot look ready for payment',async()=>{
  const rows=learners();rows[1].service_credits=null;
  rows[0].volunteer_balance=null;
  const f=make({participants:rows}),preview=await f.service.preview(context,42);
  assert.equal(preview.service_credits,null);
  assert.equal(preview.current_volunteer_balance,null);
  assert.equal(preview.maximum_potential_earned,null);
  assert.equal(preview.can_process_credits,false);
});
