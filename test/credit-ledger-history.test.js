'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createLedgerHistory,learnerSource,volunteerSource}=require('../backend/sessions/ledger-history');
const {extended}=require('../backend/database/contracts/attendance-extension');
const {stageReport}=require('../fixtures/schema-stages');
function report(){
  const r=stageReport('desktop-participants-v1');
  for(const key of ['columns','indexes','foreignKeys','checks','triggers'])r[key]=structuredClone(extended[key]);
  return r;
}
test('earned history is owner-scoped and tied to the ledger Earned transaction',async()=>{
  const calls=[];
  const history=createLedgerHistory({inspect:async()=>report(),query:async(sql,args,options)=>{
    calls.push({sql,args,options});
    return [[{total:1}],[{id:21,type_name:'Earned',credit_amount:2,library_id:1}]];
  }});
  const output=await history.list('Volunteer',7,1,{page:1,pageSize:20,search:'Oracle'});
  assert.equal(output.available,true);
  assert.equal(output.rows[0].type_name,'Earned');
  assert.equal(output.total,1);
  assert.deepEqual(calls[0].args,{personId:7,libraryId:1,search:'Oracle',offset:0,pageSize:20});
  assert(calls[0].sql.includes('owner.person_id=@personId'));
  assert(calls[0].sql.includes('ledger.earned_transaction_id'));
  assert(calls[0].sql.includes('tx.ttid=1'));
  assert.equal(calls[0].options.serializable,true);
});
test('spent history is scoped to the Library User and their exact registered library membership',async()=>{
  const calls=[];
  const history=createLedgerHistory({inspect:async()=>report(),query:async(sql,args)=>{
    calls.push({sql,args});return [[{total:1}],[{id:22,type_name:'Spent',credit_amount:2}]];
  }});
  const output=await history.list('Library User',9,2,{page:2,pageSize:10});
  assert.equal(output.rows[0].type_name,'Spent');
  assert(calls[0].sql.includes('ledger.learner_llid'));
  assert(calls[0].sql.includes('tx.ttid=2'));
  assert(calls[0].sql.includes('ul.llid=ledger.learner_llid'));
  assert.equal(calls[0].args.libraryId,2);
  assert.equal(calls[0].args.offset,10);
});
test('old database shape makes new personal history unavailable, not a guess',async()=>{
  let queries=0;
  const history=createLedgerHistory({inspect:async()=>stageReport('desktop-participants-v1'),query:async()=>{queries++}});
  const response=await history.list('Volunteer',7,1);
  assert.equal(response.available,false);assert.equal(queries,0);
});
test('role, identity and library authorization checked before any database metadata query',async()=>{
  let inspected=0;const history=createLedgerHistory({inspect:async()=>{inspected++;return report()}});
  for(const args of [
    ['Admin',7,1],['Operator',7,1],['Volunteer',0,1],
    ['Library User',7,-5],
  ])await assert.rejects(history.list(...args),{status:403});
  assert.equal(inspected,0);
});
test('each history query uses genuine joined ledger/transaction IDs, never guessed session or backup records',()=>{
  for(const source of [learnerSource,volunteerSource]){
    assert(source.includes('FROM dbo.Session_credit_settlements ledger'));
    assert(source.includes('FROM dbo.Session_credit_settlements ledger')&&source.includes('JOIN dbo.Session_participants sp'));
    assert(source.includes('ledger.settlement_id AS id'));
    assert(source.includes('JOIN dbo.Session_attendance attendance ON attendance.attendance_id=ledger.attendance_id'));
    assert(source.includes('sp.PARTICIPANT_ID=attendance.participant_id'));
    assert(!source.includes('Sessions_meetings_backup'));
    assert(!source.includes('os.request_id'));
    assert(source.includes('request_id=sp.REQUEST_ID'));
  }
});
