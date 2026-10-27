'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {stageRecordsets}=require('../fixtures/schema-stages');
const {SCHEMA_QUERY}=require('../backend/database/schema');
const {endInstant,canCompleteSession,completeInReviewedSchema,createSessionCompletionService}=require('../backend/sessions/completion-service');
const context={personId:12,libraryId:1,role:'Operator'};
function fixture({stage='desktop-participants-v1',sessionDate='2030-01-02',endTime='12:00',statusId=1,libraryId=1,missing=false,updated=true}={}){
  const state={statusId,events:[],sql:[],now:new Date('2030-01-03T10:00:00Z')};
  const sql={
    ISOLATION_LEVEL:{SERIALIZABLE:4},
    Int:'int',NVarChar:()=> 'nvarchar',MAX:4000,
    Transaction:class {
      on(name,fn){if(name==='rollback')this.onRollback=fn;}
      async begin(level){assert.equal(level,4);this.original=state.statusId;state.events.push('begin');}
      async commit(){state.events.push('commit');}
      async rollback(){state.statusId=this.original;state.events.push('rollback');this.onRollback?.();}
    },
    Request:class {
      constructor(){this.params={};}
      input(name,_type,value){this.params[name]=value;return this;}
      async query(statement){
        state.sql.push(statement);
        const result=rows=>({recordset:rows,recordsets:[rows]});
        if(statement.includes('sp_getapplock'))return result([{result:0}]);
        if(statement===SCHEMA_QUERY)return {recordsets:stageRecordsets(stage)};
        if(statement.includes('FROM authorized WHERE id=@sessionId'))
          return result(missing?[]:[{id:2,session_title:'Class',session_date:sessionDate,start_time:'11:00',end_time:endTime,status_id:state.statusId,linked_requests:2,library_id:libraryId}]);
        if(statement.startsWith('SELECT status_id,status_name FROM dbo.Statuses'))
          return result([{status_id:1,status_name:'Scheduled'},{status_id:2,status_name:'Live'},{status_id:6,status_name:'Completed'}]);
        if(statement.startsWith('UPDATE dbo.Online_sessions')){
          if(!updated || ![1,2].includes(state.statusId))return result([]);
          state.statusId=6;return result([{id:2,status_id:6}]);
        }
        throw new Error('Unexpected statement: '+statement.slice(0,120));
      }
    },
  };
  return {state,connect:async action=>action({},sql)};
}
test('a librarian completes a past scheduled session exactly once, without credit or attendance writes',async()=>{
  const f=fixture();const before=f.state.statusId;
  assert.equal(before,1);
  const answer=await completeInReviewedSchema({connect:f.connect,now:()=>f.state.now},context,2,{});
  assert.equal(answer.status_id,6);assert.equal(answer.already_completed,false);
  assert.equal(f.state.statusId,6);assert.equal(f.state.events.at(-1),'commit');
  const retry=await completeInReviewedSchema({connect:f.connect,now:()=>f.state.now},context,2,{});
  assert.equal(retry.already_completed,true);
  assert.equal(f.state.sql.filter(s=>s.startsWith('UPDATE dbo.Online_sessions')).length,1);
  assert(f.state.sql.every(s=>!/\b(INSERT|DELETE|ALTER|DROP|CREATE)\b/i.test(s)));
  assert(f.state.sql.every(s=>!/\b(Transactions|credit_balance|attendance_record)\b/i.test(s)));
});
test('completed session lifecycle validates South African end-of-session date and time',()=>{
  assert.equal(endInstant({session_date:'2030-01-02',start_time:'11:00',end_time:'12:00'}),Date.parse('2030-01-02T12:00:00+02:00'));
  assert.equal(canCompleteSession({status_id:1,session_date:'2030-01-02',start_time:'11:00',end_time:'12:00'},new Date('2030-01-02T09:59:00Z')),false);
  assert.equal(canCompleteSession({status_id:2,session_date:'2030-01-02',start_time:'11:00',end_time:'12:00'},new Date('2030-01-02T10:00:00Z')),true);
  assert.equal(canCompleteSession({status_id:6,session_date:'2030-01-02',start_time:'11:00',end_time:'12:00'},new Date('2030-01-03T10:00:00Z')),false);
  assert.equal(canCompleteSession({status_id:1,session_date:'2030-01-02',start_time:'invalid',end_time:'12:00'},new Date('2030-01-03T10:00:00Z')),false);
});
for(const [name,change] of [
  ['future end time',{sessionDate:'2030-01-04'}],
  ['wrong library',{libraryId:2}],
  ['not found',{missing:true}],
  ['unreviewed schema',{stage:'baseline-v1'}],
  ['cancelled session',{statusId:7}],
  ['changed before update',{updated:false}],
])test('completion refuses and rolls back '+name,async()=>{
  const f=fixture(change);
  const before=f.state.statusId;
  await assert.rejects(completeInReviewedSchema({connect:f.connect,now:()=>f.state.now},context,2,{}));
  assert.equal(f.state.statusId,before);assert.equal(f.state.events.at(-1),'rollback');
});
test('completion requires Librarian role, trusted session identity and no submitted credits',async()=>{
  const f=fixture();
  for(const [actor,id,body] of [
    [{...context,role:'Volunteer'},2,{}],
    [{...context,libraryId:0},2,{}],
    [context,'bad',{}],
    [context,2,{credit_amount:500}],
    [context,2,{status_id:6}],
  ])await assert.rejects(completeInReviewedSchema({connect:f.connect},actor,id,body));
  assert.deepEqual(f.state.events,[]);
});
test('completion capability remains disabled unless explicitly opted in',async()=>{
  let writes=0;
  const disabled=createSessionCompletionService({enabled:false,commit:async()=>{writes++;}});
  assert.equal(disabled.available,false);
  await assert.rejects(disabled.complete(context,2,{}),{status:405});
  assert.equal(writes,0);
  const enabled=createSessionCompletionService({enabled:true,commit:async()=>({id:2,status_id:6})});
  assert.equal(enabled.available,true);
  assert.deepEqual(await enabled.complete(context,2,{}),{id:2,status_id:6});
});
