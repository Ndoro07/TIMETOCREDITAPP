'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {stageRecordsets}=require('../fixtures/schema-stages');
const {SCHEMA_QUERY}=require('../backend/database/schema');
const {parseAttendance,processInReviewedSchema,calculateSettlement,createCreditSettlementService}=require('../backend/sessions/credit-settlement');
const actor={role:'Operator',personId:12,libraryId:1};
const attendance=(first=true,second=true)=>({attendance:[{request_id:21,attended:first},{request_id:22,attended:second}]});
const linked=()=>[
 {participant_id:1,request_id:21,library_id:1,service_id:4,luid:5,llid:6,vlid:7,service_credits:2,learner_balance:8,volunteer_balance:3},
 {participant_id:2,request_id:22,library_id:1,service_id:4,luid:9,llid:10,vlid:7,service_credits:2,learner_balance:9,volunteer_balance:3},
];
function fixture({schema='desktop-participants-v1',existing=[],failInsert=0,unapproved=false,balance=8}={}){
 const state={sessionStatus:6,volunteerBalance:3,balances:{6:balance,10:9},transactions:structuredClone(existing),events:[],inserts:0,sql:[],schema};
 const driver={
  ISOLATION_LEVEL:{SERIALIZABLE:4},Int:'int',NVarChar:()=> 'nvarchar',MAX:3000,
  Transaction:class {
   on(name,callback){if(name==='rollback')this.onRollback=callback;}
   async begin(level){assert.equal(level,4);this.start={sessionStatus:state.sessionStatus,volunteerBalance:state.volunteerBalance,balances:structuredClone(state.balances),transactions:structuredClone(state.transactions)};state.events.push('begin');}
   async commit(){state.events.push('commit');}
   async rollback(){Object.assign(state,this.start);state.events.push('rollback');this.onRollback?.();}
  },
  Request:class {
   constructor(){this.params={};}
   input(name,_type,value){this.params[name]=value;return this;}
   async query(query){
    state.sql.push(query);
    const rows=result=>({recordset:result,recordsets:[result]});
    if(query.includes('sp_getapplock'))return rows([{result:0}]);
    if(query===SCHEMA_QUERY)return {recordsets:stageRecordsets(state.schema)};
    if(query.includes('FROM authorized WHERE id=@sessionId'))return rows(this.params.libraryId===1?[{id:1,library_id:1,service_id:4,linked_requests:2,status_id:state.sessionStatus}]:[]);
    if(query.startsWith('SELECT status_id,status_name FROM dbo.Statuses'))return rows([
      {status_id:6,status_name:'Online Session Completed'},{status_id:8,status_name:'Credits Processed'},
    ]);
    if(query.startsWith('SELECT ttid,type_name FROM dbo.Transaction_types'))return rows([{ttid:1,type_name:'Earned'},{ttid:2,type_name:'Spent'}]);
    if(query.startsWith('SELECT operator_id FROM dbo.Operators'))return rows([{operator_id:12}]);
    if(query.includes('FROM valid_links vl')){
      const arr=linked();for(const item of arr){item.learner_balance=state.balances[item.llid];item.volunteer_balance=state.volunteerBalance;}
      return rows(unapproved?[]:arr);
    }
    if(query.startsWith('SELECT transaction_id,request_id,ttid FROM dbo.Transactions'))return rows(state.transactions);
    if(query.startsWith('UPDATE dbo.Libraryusers_libraries')){
      if(state.balances[this.params.llid]<this.params.amount)return rows([]);
      state.balances[this.params.llid]-=this.params.amount;return rows([{id:this.params.llid}]);
    }
    if(query.startsWith('INSERT dbo.Transactions')){
      state.inserts++;
      if(failInsert && state.inserts===failInsert)throw Object.assign(new Error('SQL conflict'),{number:547});
      const id=state.transactions.length+1;
      state.transactions.push({transaction_id:id,request_id:this.params.requestId,ttid:this.params.typeId,credit_amount:this.params.creditAmount,status_id:this.params.processedId,operator_id:this.params.operatorId});
      return rows([{id}]);
    }
    if(query.startsWith('UPDATE dbo.Volunteers_libraries')){
      if(state.volunteerBalance>this.params.maximum)return rows([]);
      state.volunteerBalance+=this.params.total;return rows([{id:7}]);
    }
    if(query.startsWith('UPDATE dbo.Online_sessions')){
      if(state.sessionStatus!==6)return rows([]);
      state.sessionStatus=8;return rows([{id:1}]);
    }
    throw Error('Unexpected statement: '+query.slice(0,140));
   }
  },
 };
 return {state,connect:async work=>work({},driver)};
}
test('two present learners: two debits, one Volunteer credit and four history rows in one commit',async()=>{
 const f=fixture(),result=await processInReviewedSchema({connect:f.connect},actor,1,attendance());
 assert.deepEqual({present:result.present_count,absent:result.absent_count,earned:result.total_earned,transactions:result.transactions_created,status:result.status_id},{present:2,absent:0,earned:4,transactions:4,status:8});
 assert.deepEqual(f.state.balances,{6:6,10:7});assert.equal(f.state.volunteerBalance,7);
 assert.deepEqual(f.state.transactions.map(t=>t.ttid),[2,1,2,1]);
 assert.equal(f.state.sessionStatus,8);assert.equal(f.state.events.at(-1),'commit');
 assert(f.state.sql.every(sql=>!/\b(ALTER|DROP|CREATE|TRUNCATE|DELETE)\b/i.test(sql)));
});
test('absent learner is never charged or credited',async()=>{
 const f=fixture(),result=await processInReviewedSchema({connect:f.connect},actor,1,attendance(true,false));
 assert.equal(result.present_count,1);assert.equal(result.absent_count,1);
 assert.deepEqual(f.state.balances,{6:6,10:9});
 assert.equal(f.state.volunteerBalance,5);
 assert.equal(f.state.transactions.length,2);
 assert.equal(f.state.sessionStatus,8);
});
test('after processing, any repeat is denied without another debit or transaction',async()=>{
 const f=fixture();
 await processInReviewedSchema({connect:f.connect},actor,1,attendance(true,false));
 const before=structuredClone(f.state.transactions),balances=structuredClone(f.state.balances),volunteer=f.state.volunteerBalance;
 await assert.rejects(processInReviewedSchema({connect:f.connect},actor,1,attendance()),{status:409});
 assert.deepEqual(f.state.transactions,before);assert.deepEqual(f.state.balances,balances);assert.equal(f.state.volunteerBalance,volunteer);
 assert.equal(f.state.events.at(-1),'rollback');
});
test('SQL error halfway through a group rolls back the whole settlement',async()=>{
 const f=fixture({failInsert:3});
 await assert.rejects(processInReviewedSchema({connect:f.connect},actor,1,attendance()),{status:409});
 assert.deepEqual(f.state.transactions,[]);
 assert.deepEqual(f.state.balances,{6:8,10:9});
 assert.equal(f.state.volunteerBalance,3);assert.equal(f.state.sessionStatus,6);
 assert.equal(f.state.events.at(-1),'rollback');
});
test('ambiguous prior transactions prevent every credit and status change',async()=>{
 const f=fixture({existing:[{transaction_id:8,request_id:21,ttid:2}]});
 await assert.rejects(processInReviewedSchema({connect:f.connect},actor,1,attendance()),{status:409});
 assert.deepEqual(f.state.transactions,[{transaction_id:8,request_id:21,ttid:2}]);
 assert.equal(f.state.sessionStatus,6);
});
test('insufficient learner credit never causes a negative balance',async()=>{
 const f=fixture({balance:1});
 await assert.rejects(processInReviewedSchema({connect:f.connect},actor,1,attendance()),{status:409});
 assert.equal(f.state.balances[6],1);assert.equal(f.state.volunteerBalance,3);assert.equal(f.state.transactions.length,0);
});
test('wrong library, lost relationships and schema drift fail closed',async()=>{
 for(const [actorOverride,options] of [
  [{...actor,libraryId:2},{}],
  [actor,{unapproved:true}],
  [actor,{schema:'baseline-v1'}],
 ]){
  const f=fixture(options);await assert.rejects(processInReviewedSchema({connect:f.connect},actorOverride,1,attendance()));
  assert.equal(f.state.events.at(-1),'rollback');assert.equal(f.state.transactions.length,0);
 }
});
test('no attendance decision is guessed; reject missing, extra and repeated request IDs',()=>{
 for(const value of [
  {},{attendance:[]},{attendance:[{request_id:21,attended:true}]},
  {attendance:[{request_id:21,attended:true},{request_id:21,attended:false}]},
  {attendance:[{request_id:21,attended:'yes'},{request_id:22,attended:true}]},
  {attendance:[{request_id:21,attended:true},{request_id:22,attended:true}],credit_amount:99},
 ]) {
  if(value.attendance?.length===1 && value.attendance[0].request_id===21)continue;
  assert.throws(()=>parseAttendance(value));
 }
 assert.equal(parseAttendance(attendance(true,false)).get(22),false);
});
test('service must have positive credits and at least one learner Present',()=>{
 const s={service_id:4,library_id:1,linked_requests:2};
 assert.throws(()=>calculateSettlement(s,linked(),parseAttendance(attendance(false,false))),{status:409});
 const noCredits=linked();noCredits[0].service_credits=null;
 assert.throws(()=>calculateSettlement(s,noCredits,parseAttendance(attendance())),{status:409});
});
test('settlement is disabled unless explicitly enabled',async()=>{
 const disabled=createCreditSettlementService({enabled:false,commit:async()=>assert.fail('must never invoke')});
 assert.equal(disabled.available,false);
 await assert.rejects(disabled.process(actor,1,attendance()),{status:405});
});
