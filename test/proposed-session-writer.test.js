const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {scheduleInTransaction,digest}=require('../backend/sessions/proposed-writer');
const {contract,source}=require('../backend/sessions/proposed-contract');
const {assertCandidate,inCopyTransaction,CONFIRM}=require('../scripts/session-writer-copy');
const {detectStage}=require('../backend/database/stages');
const {artifacts}=require('../scripts/prepare-session-writer');
const context={personId:3,role:'Volunteer',libraryId:1};
const body={library_id:1,service_id:5,request_ids:[10,11],session_title:'Review',session_date:'2099-01-01',start_slot_id:1,end_slot_id:2,platform:'Teams',join_link:'https://meet.example.com/review',note:null};
const key='13769050-e69b-4b62-bc72-4fd362e7ad86';
const requests=[10,11].map((request_id,i)=>({request_id,service_id:5,vlid:4,library_id:1,llid:20+i,luid:30+i}));
function recordsets(){return [contract.columns,contract.indexes,contract.foreignKeys,contract.checks,contract.triggers,[{database_name:'TIMETOCREDITDB',can_view_definition:1}]];}
function fixture({failAt,eligible=requests,existing=[],overlaps=[],reserved=[],managed=[],statuses=[{status_id:1,status_name:'Scheduled'}],links=[],clock='2026-10-26T00:00:00Z',lossy=false}={}){
 const calls=[],state={sessions:[],schedules:[],bridges:[],bindings:[]};
 const query=async(text,p={})=>{
  calls.push({text,p});if(failAt&&text.includes(failAt))throw Error('Injected insert failure');
  if(text.includes('FROM dbo.Timeslots'))return [[{slot_id:1,timeslot:'10:00'},{slot_id:2,timeslot:'11:00'}]];
  if(text.startsWith('WITH candidates'))return [eligible];
  if(text.startsWith('SELECT * FROM dbo.Session_schedules'))return [existing];
  if(text.includes('FULL JOIN'))return [links];
  if(text.includes('AS now_utc'))return [[{now_utc:clock}]];
  if(text.startsWith('SELECT os.session_id'))return [overlaps];
  if(text.startsWith('SELECT TOP(1) sm.'))return [reserved];
  if(text.startsWith('SELECT TOP(1) ss.'))return [managed];
  if(text.includes('FROM dbo.Statuses WHERE'))return [statuses];
  if(text.startsWith('SELECT CONVERT(nvarchar(max)'))return [[{roundtrip:lossy?'?':p.value,bytes:Buffer.byteLength(p.value)}]];
  if(text.startsWith('INSERT dbo.Online_sessions')){state.sessions.push({session_id:70,...p});return [[{session_id:70}]];}
  if(text.startsWith('INSERT dbo.Session_schedules')){state.schedules.push(p);return [];}
  if(text.startsWith('INSERT dbo.Session_participants')){const participant_id=80+state.bridges.length;state.bridges.push({participant_id,...p});return [[{participant_id}]];}
  if(text.startsWith('INSERT dbo.Session_request_bindings')){state.bindings.push(p);return [];}
  if(text.startsWith('SELECT * FROM dbo.Online_sessions'))return [[state.sessions[0]||{session_id:70}]];
  throw Error('Unexpected SQL: '+text);
 };
 return {query,calls,state};
}
test('one generated session identity is shared by N bridge/binding inserts; no attendance or credit write',async()=>{
 const f=fixture();const result=await scheduleInTransaction(f,context,body,key);
 assert.equal(result.created,true);assert.equal(result.session.session_id,70);assert.equal(result.linked_requests,2);
 assert.equal(f.state.sessions.length,1);assert.equal(f.state.schedules.length,1);assert.equal(f.state.bridges.length,2);assert.equal(f.state.bindings.length,2);
 assert.ok(f.state.bridges.every(x=>x.sessionId===70));assert.ok(f.state.bindings.every(x=>x.sessionId===70));
 assert.match(f.calls.find(x=>x.text.startsWith('INSERT dbo.Online_sessions')).text,/OUTPUT INSERTED.session_id/);
 assert.ok(f.calls.every(x=>!/(UPDATE|DELETE|INSERT).*credit_balance|INSERT.*participation/i.test(x.text)));
 assert.equal(f.state.sessions[0].note,null);assert.equal(f.state.sessions[0].status_id,1);
});
for(const [name,options]of Object.entries({revoked:{eligible:requests.slice(1)},duplicateStatus:{statuses:[{status_id:1,status_name:'Scheduled'},{status_id:99,status_name:'Scheduled'}]},existingRequest:{reserved:[{participant_id:99}]},managedOverlap:{managed:[{session_id:9}]},legacyOverlap:{overlaps:[{session_date:'2099-01-01',start_time:'10:30',end_time:'12:00'}]},ambiguousHistory:{overlaps:[{session_date:'01/02/2099',start_time:'10:00',end_time:'11:00'}]},lossyEncoding:{lossy:true},pastStart:{clock:'2099-01-01T09:00:00Z'}})){
 test('revalidation rejects '+name+' before inserting a session',async()=>{const f=fixture(options);await assert.rejects(scheduleInTransaction(f,context,body,key));assert.equal(f.state.sessions.length,0);});
}
test('adjacent legacy intervals can proceed; overlap checks include requester identity across services',async()=>{
 const f=fixture({overlaps:[{session_date:'2099-01-01',start_time:'11:00',end_time:'12:00'}]});
 await scheduleInTransaction(f,context,body,key);
 const query=f.calls.find(x=>x.text.startsWith('SELECT os.session_id'));assert.deepEqual(JSON.parse(query.p.luids),[30,31]);assert.match(query.text,/ro.person_id=@personId/);
});
for(const [name,ctx,data,k]of [['wrongRole',{...context,role:'Library User'},body,key],['wrongLibrary',{...context,libraryId:2},body,key],['duplicateIds',context,{...body,request_ids:[10,10]},key],['unsafeURL',context,{...body,join_link:'http://meet.example.com'},key],['badKey',context,body,'1'],['unknownField',context,{...body,created_by_person_id:7},key]])test('rejects '+name,async()=>{const f=fixture();await assert.rejects(scheduleInTransaction(f,ctx,data,k));assert.equal(f.state.sessions.length,0);});
test('canonical retries sort request selection but bind owner and payload',()=>{
 const {schedulePlan}=require('../backend/sessions/validation'),slots=[{slot_id:1,timeslot:'10:00'},{slot_id:2,timeslot:'11:00'}];const plan=schedulePlan(body,slots,new Date(0));
 assert.equal(digest(plan,1,2,3),digest({...plan,request_ids:[11,10]},1,2,3));
 assert.notEqual(digest(plan,1,2,3),digest(plan,1,2,4));assert.notEqual(digest(plan,1,2,3),digest({...plan,session_title:'Other'},1,2,3));
});
test('same key and payload replay the existing identity without writes after session start',async()=>{
 const initial=fixture();await scheduleInTransaction(initial,context,body,key);
 const links=requests.map((r,i)=>({...r,session_id:70,participant_id:80+i,participant_request_id:r.request_id,participant_session_id:70}));
 const existing=[{session_id:70,created_by_person_id:3,payload_hash:Buffer.from(initial.state.schedules[0].hash,'hex')}];
 const retry=fixture({existing,links,clock:'2100-01-01T00:00:00Z'});const result=await scheduleInTransaction(retry,context,body,key);
 assert.equal(result.replayed,true);assert.equal(result.session.session_id,70);assert.equal(retry.state.sessions.length,0);
 for(const options of [{existing:[{...existing[0],created_by_person_id:4}],links},{existing,links:[]},{existing,links,eligible:[]}])await assert.rejects(scheduleInTransaction(fixture(options),context,body,key));
 await assert.rejects(scheduleInTransaction(fixture({existing,links}),context,{...body,session_title:'Changed'},key));
});
test('proposal is not an admitted production schema; exact rehearsal guard rejects metadata drift',()=>{
 assertCandidate(recordsets(),contract);assert.throws(()=>detectStage(recordsets()));
 for(const key of [0,1,2,3,4]){const changed=structuredClone(recordsets());if(changed[key].length)changed[key].pop();else changed[key].push({trigger_name:'unexpected'});assert.throws(()=>assertCandidate(changed,contract));}
 const disabled=structuredClone(recordsets());disabled[2][0].is_disabled=true;assert.throws(()=>assertCandidate(disabled,contract));
});
test('review SQL is reproducible, additive and refuses destructive down when evidence exists',()=>{
 for(const [name,value]of Object.entries(artifacts()))assert.equal(require('../scripts/sql-artifact-text').sqlArtifactText(fs.readFileSync(path.join(__dirname,'../migrations/phase7-session-participants',name),'utf8')),value);
 const up=artifacts()['001-up.sql'],down=artifacts()['001-down-empty-only.sql'];
 assert.equal((up.match(/CREATE TABLE/g)||[]).length,2);assert.doesNotMatch(up,/ALTER TABLE.*(?:DROP|ALTER COLUMN)|INSERT INTO|COMMIT|UPDATE dbo/);
 assert.match(up,/released_at_utc\] IS NULL/);assert.match(up,/release_reason\] IS NOT NULL/);assert.match(down,/IF EXISTS/);assert.doesNotMatch(down,/DELETE|TRUNCATE|REVOKE/);
 assert.equal(source.columns.length,93); // Includes six verified backup columns; no original column is removed by the expansion.
 for(const column of source.columns)assert.ok(contract.columns.some(c=>c.table_name===column.table_name&&c.column_name===column.column_name));
});
// Simulates the native driver's transaction lifecycle; these are not native SQL tests.
function nativeFixture(failAt){
 const f=fixture({failAt}),events={};let committed=0,rolledBack=0,begun;
 class Transaction{on(name,cb){events[name]=cb;}async begin(level){begun=level;}async commit(){if(failAt==='COMMIT')throw Error('Injected commit failure');committed++;}async rollback(){rolledBack++;for(const rows of Object.values(f.state))rows.splice(0);events.rollback?.();}}
 class Request{input(){return this;}async query(text){if(text.includes('sp_getapplock'))return {recordsets:[[{result:0}]]};if(text===require('../backend/database/schema').SCHEMA_QUERY)return {recordsets:recordsets()};return {recordsets:[]};}}
 const pool={request:()=>({query:async()=>({recordset:[{server_name:'P7TEST\\SESSIONCOPY',database_name:'TIMETOCREDITDB',copy_marker:'desktop-session-writer-disposable-v1'}]})})};
 return {...f,connect:async work=>work(pool,{Transaction,Request,Int:'int',NVarChar:()=>'',MAX:'max',ISOLATION_LEVEL:{SERIALIZABLE:'SERIALIZABLE'}}),outcome:()=>({committed,rolledBack,begun})};
}
for(const failAt of ['INSERT dbo.Online_sessions','INSERT dbo.Session_schedules','INSERT dbo.Session_participants','INSERT dbo.Session_request_bindings','SELECT * FROM dbo.Online_sessions','COMMIT'])test('caller transaction rolls everything back on '+failAt,async()=>{
 const previous=[process.env.PHASE7_WRITER_COPY_TESTS,process.env.PHASE7_COPY_SERVER];process.env.PHASE7_WRITER_COPY_TESTS=CONFIRM;process.env.PHASE7_COPY_SERVER='P7TEST\\SESSIONCOPY';
 try{const f=nativeFixture(failAt);await assert.rejects(inCopyTransaction(()=>scheduleInTransaction(f,context,body,key),{connect:f.connect,commit:true,targetContract:contract}),/Injected/);assert.deepEqual(f.outcome(),{committed:0,rolledBack:1,begun:'SERIALIZABLE'});assert.ok(Object.values(f.state).every(x=>x.length===0));}
 finally{for(const [i,name]of ['PHASE7_WRITER_COPY_TESTS','PHASE7_COPY_SERVER'].entries()){if(previous[i]===undefined)delete process.env[name];else process.env[name]=previous[i];}}
});
// A serialized in-memory model checks operation semantics only, never SQL lock behavior.
function concurrentModel(){
 const f=fixture();let tail=Promise.resolve();
 const query=async(text,p)=>{
  if(text.startsWith('SELECT * FROM dbo.Session_schedules'))return [f.state.schedules.filter(s=>s.key===p.key).map(s=>({session_id:s.sessionId,created_by_person_id:s.personId,payload_hash:Buffer.from(s.hash,'hex')}))];
  if(text.includes('FULL JOIN'))return [f.state.bindings.map(b=>({request_id:b.requestId,llid:b.llid,luid:b.luid,library_id:b.libraryId,service_id:b.serviceId,participant_request_id:b.requestId,participant_session_id:b.sessionId}))];
  if(text.startsWith('SELECT TOP(1) sm.'))return [f.state.bridges.filter(b=>JSON.parse(p.ids).includes(b.requestId))];
  if(text.startsWith('SELECT TOP(1) ss.'))return [f.state.schedules];
  return f.query(text,p);
 };
 return {state:f.state,run:(data,key)=>{
  const run=tail.then(async()=>{const before=structuredClone(f.state);try{return await scheduleInTransaction({query},context,data,key);}catch(error){Object.assign(f.state,before);throw error;}});
  tail=run.catch(()=>{});return run;
 }};
}
test('modeled concurrent same-key retries share one identity',async()=>{
 const m=concurrentModel(),results=await Promise.all([m.run(body,key),m.run({...body,request_ids:[11,10]},key)]);
 assert.deepEqual(results.map(r=>r.session.session_id),[70,70]);assert.deepEqual(results.map(r=>r.replayed),[false,true]);assert.equal(m.state.sessions.length,1);assert.equal(m.state.bridges.length,2);
});
for(const [name,data,nextKey]of [['different payload',{...body,session_title:'Other'},key],['different key',body,'23769050-e69b-4b62-bc72-4fd362e7ad86'],['overlapping owner',{...body,request_ids:[11]},'23769050-e69b-4b62-bc72-4fd362e7ad86']])test('modeled race rejects '+name+' with no partial second session',async()=>{
 const m=concurrentModel(),results=await Promise.allSettled([m.run({...body,request_ids:[10]},key),m.run(data,nextKey)]);
 assert.equal(results.filter(r=>r.status==='fulfilled').length,1);assert.equal(results.filter(r=>r.status==='rejected').length,1);assert.equal(m.state.sessions.length,1);assert.equal(m.state.bridges.length,1);assert.equal(m.state.bindings.length,1);
});
test('temporal proposal parsing remains opt-in and preserves changed interval checks',()=>{
 const {expressionHash}=require('../backend/database/sql-expression');const check=contract.checks.find(c=>c.constraint_name==='CK_P7W_interval').definition;
 assert.throws(()=>expressionHash(check));
 assert.notEqual(expressionHash(check,{temporalProposal:true}),expressionHash(check.replace('120','0'),{temporalProposal:true}));
 assert.throws(()=>expressionHash("GETDATE()>[starts_at]",{temporalProposal:true}));
});
test('new copy guard rejects both known live instances even with an opt-in and marker',async()=>{
 const {assertCopy}=require('../scripts/session-writer-copy');const previous=[process.env.PHASE7_WRITER_COPY_TESTS,process.env.PHASE7_COPY_SERVER];
 try{
  process.env.PHASE7_WRITER_COPY_TESTS=CONFIRM;
  for(const server_name of ['SAVAGEZA\\SQLEXPRESS','LAPTOP-PK6NTIG6\\SQLEXPRESS']){
   process.env.PHASE7_COPY_SERVER=server_name;
   const pool={request:()=>({query:async()=>({recordset:[{server_name,database_name:'TIMETOCREDITDB',copy_marker:'desktop-session-writer-disposable-v1'}]})})};
   await assert.rejects(assertCopy(pool),/target verification failed/);
  }
  delete process.env.PHASE7_WRITER_COPY_TESTS;await assert.rejects(assertCopy({}),/Explicit restored-copy opt-in/);
 }finally{for(const [i,name]of ['PHASE7_WRITER_COPY_TESTS','PHASE7_COPY_SERVER'].entries()){if(previous[i]===undefined)delete process.env[name];else process.env[name]=previous[i];}}
});
