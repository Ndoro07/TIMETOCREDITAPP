'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {stageReport}=require('../fixtures/schema-stages');
const {extended}=require('../backend/database/contracts/attendance-extension');
const {detectStage,verifyAttendanceStage}=require('../backend/database/stages');
const {SCHEMA_QUERY}=require('../backend/database/schema');
const {readAccounting,confirmAttendance,processCredits,createSessionAccountingService,
  listAccountingSessions,processingState}=require('../backend/sessions/accounting-service');
const ctx={personId:12,libraryId:1,role:'Operator'};
const decisions=[{participant_id:21,attended:true},{participant_id:22,attended:false}];
function extensionRecordsets(){
  const report=stageReport('desktop-participants-v1');
  for(const key of ['columns','indexes','foreignKeys','checks','triggers'])report[key]=structuredClone(extended[key]);
  return [report.columns,report.indexes,report.foreignKeys,report.checks,report.triggers,[report.context]];
}
function mock({stage='extended',statuses=[
  {status_id:1,status_name:'Scheduled'},
  {status_id:2,status_name:'Live'},
  {status_id:4,status_name:'Approved'},
  {status_id:6,status_name:'Completed'},
  {status_id:8,status_name:'Credits Processed'},
],sessionStatus=6,participants,listRows}={}){
  const state={
    balances:{21:6,22:6},volunteerBalance:10,
    attendance:[],settlements:[],transactions:[],
    lastId:100,lastAttendanceId:200,lastSettlementId:300,queries:[],events:[],failLedger:false,
    sessionStatus,
    participants:participants||[
      {participant_id:21,request_id:41,requester:'First Learner',service_id:4,library_id:1,luid:1,llid:21,vlid:7,service_credits:2},
      {participant_id:22,request_id:42,requester:'Second Learner',service_id:4,library_id:1,luid:2,llid:22,vlid:7,service_credits:2},
    ],
    listRows:listRows||[],
  };
  const schemaSets=stage==='extended'?extensionRecordsets():[
    ...(()=>{const r=stageReport(stage);return [r.columns,r.indexes,r.foreignKeys,r.checks,r.triggers,[r.context]]})(),
  ];
  const sql={
    ISOLATION_LEVEL:{SERIALIZABLE:4},Int:'int',Bit:'bit',NVarChar:()=> 'nvarchar',MAX:1000,
    Transaction:class {
      on(name,fn){if(name==='rollback')this.onRollback=fn;}
      async begin(iso){assert.equal(iso,4);this.snapshot=structuredClone({
        balances:state.balances,volunteerBalance:state.volunteerBalance,
        attendance:state.attendance,settlements:state.settlements,
        transactions:state.transactions,lastId:state.lastId,
        lastAttendanceId:state.lastAttendanceId,lastSettlementId:state.lastSettlementId
      });state.events.push('begin');}
      async commit(){state.events.push('commit');}
      async rollback(){
        Object.assign(state,this.snapshot);state.events.push('rollback');this.onRollback?.();
      }
    },
    Request:class {
      constructor(){this.p={};}
      input(name,_type,value){this.p[name]=value;return this;}
      async query(q){
        state.queries.push(q);
        const result=records=>({recordset:records,recordsets:[records]});
        if(q.includes('sp_getapplock'))return result([{result:0}]);
        if(q===SCHEMA_QUERY)return {recordsets:schemaSets};
        if(q.includes('FROM authorized WHERE id=@sessionId'))return result([{
          id:9,session_title:'Class',session_date:'2026-10-21',
          start_time:'10:00',end_time:'11:00',platform:'Teams',volunteer:'Tutor Example',status_name:'Completed',
          service_id:4,library_id:1,library_name:'Central Library',
          status_id:state.sessionStatus,linked_requests:state.participants.length,
        }]);
        if(q.startsWith('SELECT operator_id FROM dbo.Operators'))return result([{operator_id:3}]);
        if(q.includes('SELECT vl.participant_id,vl.request_id'))return result(state.participants.map(p=>({
          ...p,learner_balance:state.balances[p.llid],volunteer_balance:state.volunteerBalance,
        })));
        if(q.startsWith('SELECT status_id,status_name FROM dbo.Statuses'))return result(statuses);
        if(q.startsWith('SELECT a.* FROM dbo.Session_attendance'))return result(structuredClone(state.attendance));
        if(q.startsWith('SELECT x.*,a.participant_id FROM dbo.Session_credit_settlements'))
          return result(state.settlements.map(x=>({
            ...structuredClone(x),
            participant_id:state.attendance.find(a=>a.attendance_id===x.attendance_id)?.participant_id,
          })));
        if(q.startsWith('SELECT ttid,type_name FROM dbo.Transaction_types'))return result([
          {ttid:1,type_name:'Earned'},{ttid:2,type_name:'Spent'}
        ]);
        if(q.includes('AS attendance_count')&&q.includes('OFFSET @offset ROWS'))return {recordsets:[[{total:state.listRows.length}],structuredClone(state.listRows)]};
        if(q.startsWith('INSERT dbo.Session_attendance')){
          const id=++state.lastAttendanceId;
          state.attendance.push({attendance_id:id,participant_id:this.p.participantId,attended:this.p.attended,
            confirmed_by_operator_id:this.p.operatorId,confirmed_at_utc:'2026-10-27T10:00:00Z'});
          return result([{id,participant_id:this.p.participantId}]);
        }
        if(q.startsWith('UPDATE dbo.Libraryusers_libraries')){
          if(state.balances[this.p.llid]<this.p.amount)return result([]);
          state.balances[this.p.llid]-=this.p.amount;
          return result([{id:this.p.llid}]);
        }
        if(q.startsWith('UPDATE dbo.Volunteers_libraries')){
          if(state.volunteerBalance>this.p.limit)return result([]);
          state.volunteerBalance+=this.p.total;
          return result([{id:this.p.vlid}]);
        }
        if(q.startsWith('INSERT dbo.Transactions')){
          const id=++state.lastId;
          state.transactions.push({...this.p,transaction_id:id});
          return result([{id}]);
        }
        if(q.startsWith('INSERT dbo.Session_credit_settlements')){
          if(state.failLedger)throw Object.assign(new Error('Synthetic FK failure'),{number:547});
          const id=++state.lastSettlementId;
          if(!state.attendance.some(a=>a.attendance_id===this.p.attendanceId))
            throw Object.assign(new Error('Unknown attendance FK'),{number:547});
          state.settlements.push({
            settlement_id:id,attendance_id:this.p.attendanceId,
            spent_transaction_id:this.p.spentId,earned_transaction_id:this.p.earnedId,
            llid:this.p.llid,vlid:this.p.vlid,
            credit_amount:this.p.amount,operator_id:this.p.operatorId,
          });
          return result([{id,attendance_id:this.p.attendanceId}]);
        }
        throw Error('Unexpected SQL in accounting test: '+q.slice(0,140));
      }
    },
  };
  return {state,connect:async cb=>cb({},sql)};
}
const opts=fixture=>({connect:fixture.connect});
test('exact schema accepts additive attendance extension without weakening original participant guard',()=>{
  const complete=extensionRecordsets();
  assert.equal(verifyAttendanceStage(complete),'desktop-attendance-v1');
  assert.equal(detectStage(complete),'desktop-participants-v1');
  const report=stageReport('desktop-participants-v1');
  const original=[report.columns,report.indexes,report.foreignKeys,report.checks,report.triggers,[report.context]];
  assert.equal(detectStage(original),'desktop-participants-v1');
  assert.throws(()=>verifyAttendanceStage(original));
  const corrupted=structuredClone(complete);corrupted[0][corrupted[0].length-1].max_length++;
  assert.throws(()=>verifyAttendanceStage(corrupted));
  const foreignKeyDrift=structuredClone(complete);foreignKeyDrift[2].pop();
  assert.throws(()=>verifyAttendanceStage(foreignKeyDrift));
});
test('attendance and settlement have independent auto-generated primary keys and one-to-one foreign keys',()=>{
  const attendance=extended.columns.find(c=>c.table_name==='Session_attendance'&&c.column_name==='attendance_id');
  const settlement=extended.columns.find(c=>c.table_name==='Session_credit_settlements'&&c.column_name==='settlement_id');
  for(const column of [attendance,settlement]){
    assert.equal(column.is_identity,true);
    assert.equal(column.identity_seed,'1');
    assert.equal(column.identity_increment,'1');
  }
  assert(extended.indexes.some(i=>i.table_name==='Session_attendance'&&i.index_name==='PK_Session_attendance'&&i.column_name==='attendance_id'&&i.is_primary_key));
  assert(extended.indexes.some(i=>i.table_name==='Session_credit_settlements'&&i.index_name==='PK_Session_credit_settlements'&&i.column_name==='settlement_id'&&i.is_primary_key));
  assert(extended.indexes.some(i=>i.table_name==='Session_attendance'&&i.index_name==='UQ_Session_attendance_participant'&&i.column_name==='participant_id'&&i.is_unique));
  assert(extended.indexes.some(i=>i.table_name==='Session_credit_settlements'&&i.index_name==='UQ_Session_settlements_attendance'&&i.column_name==='attendance_id'&&i.is_unique));
  assert(extended.foreignKeys.some(f=>f.source_table==='Session_attendance'&&f.source_column==='participant_id'&&f.target_table==='Session_participants'&&f.target_column==='PARTICIPANT_ID'));
  assert(extended.foreignKeys.some(f=>f.source_table==='Session_credit_settlements'&&f.source_column==='attendance_id'&&f.target_table==='Session_attendance'&&f.target_column==='attendance_id'));
  assert(extended.columns.some(c=>c.table_name==='Session_credit_settlements'&&c.column_name==='llid'));
  assert(extended.columns.some(c=>c.table_name==='Session_credit_settlements'&&c.column_name==='vlid'));
  assert(extended.columns.some(c=>c.table_name==='Session_credit_settlements'&&c.column_name==='processed_at'));
  for(const outdated of ['learner_llid','volunteer_vlid','processed_at_utc']){
    assert(!extended.columns.some(c=>c.table_name==='Session_credit_settlements'&&c.column_name===outdated));
  }
  assert(extended.foreignKeys.some(f=>f.source_table==='Session_credit_settlements'&&f.source_column==='llid'&&f.target_table==='Libraryusers_libraries'&&f.target_column==='llid'));
  assert(extended.foreignKeys.some(f=>f.source_table==='Session_credit_settlements'&&f.source_column==='vlid'&&f.target_table==='Volunteers_libraries'&&f.target_column==='vlid'));
  assert(extended.columns.some(c=>c.table_name==='Session_credit_settlements'&&c.column_name==='operator_id'));
  assert(!extended.columns.some(c=>c.table_name==='Session_credit_settlements'&&c.column_name==='processed_by_operator_id'));
  assert(extended.foreignKeys.some(f=>f.source_table==='Session_credit_settlements'&&f.source_column==='operator_id'&&f.target_table==='Operators'&&f.target_column==='operator_id'));
  assert(extended.foreignKeys.some(f=>f.source_table==='Session_credit_settlements'&&f.source_column==='spent_transaction_id'&&f.target_table==='Transactions'&&f.target_column==='transaction_id'));
  assert(extended.foreignKeys.some(f=>f.source_table==='Session_credit_settlements'&&f.source_column==='earned_transaction_id'&&f.target_table==='Transactions'&&f.target_column==='transaction_id'));
});
test('explicit Present/Absent confirmation writes each participant once and safely replays identical decisions',async()=>{
  const f=mock();
  const first=await confirmAttendance(opts(f),ctx,9,{decisions});
  assert.equal(first.recorded,2);
  assert.deepEqual(f.state.attendance.map(r=>r.attended),[true,false]);
  assert.deepEqual(f.state.attendance.map(r=>r.attendance_id),[201,202]);
  assert.deepEqual(f.state.transactions,[]);
  const retry=await confirmAttendance(opts(f),ctx,9,{decisions});
  assert.equal(retry.already_confirmed,true);
  assert.equal(f.state.attendance.length,2);
  await assert.rejects(confirmAttendance(opts(f),ctx,9,{decisions:[{participant_id:21,attended:false},decisions[1]]}),{status:409});
  assert.equal(f.state.attendance.length,2);
});
test('credit-processing session list distinguishes eligible, processed and inconsistent records',async()=>{
  assert.deepEqual(processingState({linked_requests:2,attendance_count:0,present_count:0,settlement_count:0}),
    {credit_processing_status:'Attendance required',credit_processing_selectable:true});
  assert.deepEqual(processingState({linked_requests:2,attendance_count:2,present_count:1,settlement_count:0}),
    {credit_processing_status:'Ready to process',credit_processing_selectable:true});
  assert.deepEqual(processingState({linked_requests:2,attendance_count:2,present_count:1,settlement_count:1}),
    {credit_processing_status:'Processed',credit_processing_selectable:false});
  assert.deepEqual(processingState({linked_requests:2,attendance_count:2,present_count:0,settlement_count:0}),
    {credit_processing_status:'No credits due',credit_processing_selectable:false});
  assert.deepEqual(processingState({linked_requests:2,attendance_count:1,present_count:1,settlement_count:0}),
    {credit_processing_status:'Review required',credit_processing_selectable:false});
  const base={id:9,session_title:'Class',service_name:'Maths',volunteer:'Tutor Example',library_name:'Central Library',
    session_date:'2026-10-21',start_time:'10:00',end_time:'11:00',platform:'Teams',status_id:6,status_name:'Completed',linked_requests:2};
  const f=mock({listRows:[
    {...base,attendance_count:0,present_count:0,settlement_count:0},
    {...base,id:10,attendance_count:2,present_count:1,settlement_count:1},
  ]});
  const result=await listAccountingSessions(opts(f),ctx,{page:1,pageSize:10,search:'Class'});
  assert.equal(result.total,2);assert.equal(result.rows[0].credit_processing_status,'Attendance required');
  assert.equal(result.rows[1].credit_processing_status,'Processed');
  assert(f.state.queries.some(sql=>sql.includes("@LockMode='Shared'")));
  const listSql=f.state.queries.find(sql=>sql.includes('AS attendance_count'));
  assert(listSql.includes('a.status_id=@completedStatus'));
  assert(listSql.includes('Session_credit_settlements'));
  assert(!listSql.includes('Sessions_meetings_backup'));
  assert.equal(f.state.events.at(-1),'commit');
});
test('one Present learner spends 2 and Volunteer earns 2; Absent learner remains unchanged; retries do nothing',async()=>{
  const f=mock();await confirmAttendance(opts(f),ctx,9,{decisions});
  const before=await readAccounting(opts(f),ctx,9);
  assert.equal(before.can_process_credits,true);
  assert.equal(before.present,1);assert.equal(before.absent,1);
  const paid=await processCredits(opts(f),ctx,9,{});
  assert.equal(paid.processed,1);assert.equal(paid.total_credits,2);
  assert.equal(paid.total_spent,2);assert.equal(paid.total_earned,2);
  assert.deepEqual(paid.transactions,[{learner:'First Learner',spent_credits:2,earned_credits:2}]);
  assert.equal(f.state.balances[21],4);assert.equal(f.state.balances[22],6);
  assert.equal(f.state.volunteerBalance,12);
  assert.deepEqual(f.state.transactions.map(r=>r.ttid),[2,1]);
  assert.equal(f.state.transactions.length,2);assert.equal(f.state.settlements.length,1);
  assert.equal(f.state.settlements[0].settlement_id,301);
  assert.equal(f.state.settlements[0].attendance_id,201);
  assert.equal(f.state.settlements[0].operator_id,3);
  assert.equal(f.state.settlements[0].spent_transaction_id,f.state.transactions[0].transaction_id);
  assert.equal(f.state.settlements[0].earned_transaction_id,f.state.transactions[1].transaction_id);
  const again=await processCredits(opts(f),ctx,9,{});
  assert.equal(again.already_processed,true);
  assert.deepEqual(again.transactions,paid.transactions);
  assert.equal(f.state.transactions.length,2);assert.equal(f.state.volunteerBalance,12);
});
test('two Present learners each spend 2; Volunteer earns total of 4',async()=>{
  const f=mock();
  await confirmAttendance(opts(f),ctx,9,{decisions:[{participant_id:21,attended:true},{participant_id:22,attended:true}]});
  const paid=await processCredits(opts(f),ctx,9,{});
  assert.equal(paid.total_credits,4);assert.equal(f.state.volunteerBalance,14);
  assert.deepEqual(f.state.balances,{21:4,22:4});
  assert.deepEqual(f.state.transactions.map(r=>r.ttid),[2,1,2,1]);
  assert.equal(f.state.settlements.length,2);
});
test('an injected ledger failure rolls back balances and both Earned/Spent transactions',async()=>{
  const f=mock();await confirmAttendance(opts(f),ctx,9,{decisions});
  f.state.failLedger=true;
  const baseline=structuredClone({balances:f.state.balances,volunteerBalance:f.state.volunteerBalance,
    settlements:f.state.settlements,transactions:f.state.transactions});
  await assert.rejects(processCredits(opts(f),ctx,9,{}),{status:409});
  assert.deepEqual({balances:f.state.balances,volunteerBalance:f.state.volunteerBalance,
    settlements:f.state.settlements,transactions:f.state.transactions},baseline);
  assert.equal(f.state.events.at(-1),'rollback');
});
test('insufficient learner balance prevents any credit writes',async()=>{
  const f=mock();f.state.balances[21]=1;
  await confirmAttendance(opts(f),ctx,9,{decisions});
  const preview=await readAccounting(opts(f),ctx,9);
  assert.equal(preview.can_process_credits,false);
  await assert.rejects(processCredits(opts(f),ctx,9,{}),{status:409});
  assert.equal(f.state.transactions.length,0);
});
test('a duplicate learner linked twice blocks settlement rather than double-charging',async()=>{
  const f=mock({participants:[
    {participant_id:21,request_id:41,requester:'First',service_id:4,library_id:1,luid:1,llid:21,vlid:7,service_credits:2},
    {participant_id:22,request_id:42,requester:'First',service_id:4,library_id:1,luid:1,llid:21,vlid:7,service_credits:2},
  ]});
  await confirmAttendance(opts(f),ctx,9,{decisions:[{participant_id:21,attended:true},{participant_id:22,attended:true}]});
  const preview=await readAccounting(opts(f),ctx,9);
  assert.equal(preview.can_process_credits,false);
  await assert.rejects(processCredits(opts(f),ctx,9,{}),{status:409});
  assert.equal(f.state.transactions.length,0);
});
test('original schema and sessions not Completed refuse attendance and credits',async()=>{
  const a=mock({stage:'desktop-participants-v1'});
  await assert.rejects(readAccounting(opts(a),ctx,9));
  assert.equal(a.state.events.at(-1),'rollback');
  const b=mock({sessionStatus:1});
  await assert.rejects(confirmAttendance(opts(b),ctx,9,{decisions}),{status:409});
  assert.equal(b.state.attendance.length,0);
});
test('attendance cannot be changed after processing credits; no browser-specified amount',async()=>{
  const f=mock();await confirmAttendance(opts(f),ctx,9,{decisions});
  await processCredits(opts(f),ctx,9,{});
  await assert.rejects(confirmAttendance(opts(f),ctx,9,{decisions}),{status:409});
  await assert.rejects(processCredits(opts(f),ctx,9,{credit_amount:500}),{status:400});
  assert.equal(f.state.transactions.length,2);
});
test('all absence leads to no debit or credit; no attendance is inferred before confirmation',async()=>{
  const f=mock();
  assert.equal((await readAccounting(opts(f),ctx,9)).confirmed,0);
  await confirmAttendance(opts(f),ctx,9,{decisions:[{participant_id:21,attended:false},{participant_id:22,attended:false}]});
  const result=await processCredits(opts(f),ctx,9,{});
  assert.equal(result.processed,0);assert.equal(f.state.transactions.length,0);
});
test('disabled accounting refuses writes before connecting to SQL Server',async()=>{
  let connections=0;
  const s=createSessionAccountingService({enabled:false,connect:async()=>{connections++;}});
  assert.equal((await s.preview(ctx,9)).available,false);
  await assert.rejects(s.confirmAttendance(ctx,9,{decisions}),{status:405});
  await assert.rejects(s.processCredits(ctx,9,{}),{status:405});
  assert.equal(connections,0);
});
