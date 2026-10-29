const{test}=require('node:test');const assert=require('node:assert/strict');const contract=require('../backend/database/admin-schema.json');
const{createSqlWriteStore,assertSchema}=require('../backend/admin/write-store');
const {stageRecordsets}=require('../fixtures/schema-stages');
const {extended:attendanceContract}=require('../backend/database/contracts/attendance-extension');
const {detectStage,verifyAttendanceStage}=require('../backend/database/stages');
const {diagnoseSchema}=require('../backend/database/schema-diagnostics');
function attendanceRecordsets(){
 const c=structuredClone(attendanceContract);
 return [c.columns,c.indexes,c.foreignKeys,c.checks,c.triggers,[{
   database_name:c.database,
   database_collation:c.database_collation,
   can_view_definition:1,
 }]];
}
// Model exactly the user's migration: only the unused backup table disappears.
function removeUnusedBackup(recordsets){
 const output=structuredClone(recordsets);
 const name='Sessions_meetings_backup';
 output[0]=output[0].filter(row=>row.table_name!==name);
 output[1]=output[1].filter(row=>row.table_name!==name);
 output[2]=output[2].filter(row=>row.source_table!==name&&row.target_table!==name);
 output[3]=output[3].filter(row=>row.table_name!==name);
 output[4]=output[4].filter(row=>row.table_name!==name);
 return output;
}
function metadata(){return stageRecordsets();}
test('write guard accepts the reviewed schema and rejects drift, incomplete visibility, triggers and changed FKs',()=>{
 assert.doesNotThrow(()=>assertSchema(metadata()));
 for(const mutate of[(m)=>m[0].pop(),(m)=>m[2][0].delete_action='CASCADE',(m)=>m[4].push({is_disabled:false}),(m)=>m[5][0].can_view_definition=0]){const m=metadata();mutate(m);assert.throws(()=>assertSchema(m),/schema review/);}
});
function fakeConnection({failInsert=false,encodingFailure=false,invalidCollation=false,decisionChanged=false,decisionFailure=false,offeringChanged=false,deleteFailure=null,deleteChanged=false,stage='baseline-v1',referenceTable,bridgeHistory=false}={}){
 const log=[];let transaction;
 const sql={ISOLATION_LEVEL:{SERIALIZABLE:'serializable'},Int:'int',MAX:'max',NVarChar:(length)=>'nvarchar:'+length};
 sql.Transaction=class{constructor(){transaction=this;}on(){}async begin(level){log.push(['begin',level]);}async commit(){log.push(['commit']);}async rollback(){log.push(['rollback']);}};
 sql.Request=class{constructor(tx){assert.equal(tx,transaction);this.parameters={};}input(name,type,value){this.parameters[name]=value;return this;}async query(text){log.push(['query',text,this.parameters]);
  if(text.includes('sp_getapplock'))return{recordsets:[[{result:0}]]};
  if(text.includes('sys.columns')){
   const result=stage==='desktop-attendance-v1'?attendanceRecordsets():
     stage==='desktop-attendance-no-backup'?removeUnusedBackup(attendanceRecordsets()):
     stage==='desktop-participants-no-backup'?removeUnusedBackup(stageRecordsets('desktop-participants-v1')):
     stageRecordsets(stage);
   if(invalidCollation)for(const column of result[0])column.collation_name='invalid;SQL';
   return{recordsets:result};
  }
  if(referenceTable && text.startsWith('SELECT TOP (1) 1 AS in_use FROM [dbo].['+referenceTable+']'))return{recordsets:[[{in_use:1}]]};
  if(bridgeHistory && text.includes('SELECT TOP(1) sm.sr_id'))return{recordsets:[[{sr_id:77}]]};
  if(text.includes('AS roundtrip'))return{recordsets:[[{roundtrip:encodingFailure?'?':this.parameters.value,bytes:this.parameters.value.length}]]};
  if(text.startsWith('UPDATE s SET status_id') || text.startsWith('UPDATE r SET status_id')){if(decisionFailure)throw Object.assign(new Error('private failure'),{number:1205});return{recordsets:[decisionChanged?[]:[{id:2}]]};}
  if(text.startsWith('INSERT')){if(failInsert)throw Object.assign(new Error('private sql detail'),{number:547});return{recordsets:[offeringChanged?[]:[{id:123}]]};}
  if(text.startsWith('DELETE FROM')){if(deleteFailure)throw Object.assign(new Error('private SQL Server error'),deleteFailure);return{recordsets:[deleteChanged?[]:[{id:this.parameters.id}]]};}
  return{recordsets:[[]]};
 }};return{log,connect:async(work)=>work({},sql)};
}
test('SQL transaction uses parameterized values, a transaction-owned application lock and identity OUTPUT',async()=>{
 const f=fakeConnection(),store=createSqlWriteStore(f.connect);const id=await store.transaction((tx)=>tx.insert('Cities',{city_name:"Example'; --"}));assert.equal(id,123);
 assert.deepEqual(f.log[0],['begin','serializable']);assert.deepEqual(f.log.at(-1),['commit']);const insert=f.log.find((r)=>r[0]==='query'&&r[1].startsWith('INSERT'));
 assert.match(insert[1],/OUTPUT INSERTED\.\[city_id\]/);assert(!insert[1].includes("Example'"));assert.equal(insert[2].value0,"Example'; --");
 assert(f.log.some((r)=>r[1]?.includes("@LockOwner='Transaction'")));
});
test('SQL mutation failure rolls back and returns a safe constraint error',async()=>{
 const f=fakeConnection({failInsert:true}),store=createSqlWriteStore(f.connect);await assert.rejects(store.transaction((tx)=>tx.insert('Cities',{city_name:'Example'})),/historical reference/);assert.deepEqual(f.log.at(-1),['rollback']);assert(!f.log.some((r)=>r[0]==='commit'));
});
test('unrepresentable varchar input is rejected and rolled back before INSERT',async()=>{
 const f=fakeConnection({encodingFailure:true}),store=createSqlWriteStore(f.connect);await assert.rejects(store.transaction((tx)=>tx.insert('Cities',{city_name:'Unicode name'})),/character encoding/);assert(!f.log.some((r)=>r[1]?.startsWith('INSERT')));assert.deepEqual(f.log.at(-1),['rollback']);
});

test('SQL storage prohibits global-person deletion, library creation and credit/role edits',async()=>{
 for(const work of[(tx)=>tx.remove('Persons',5),(tx)=>tx.insert('Libraries',{library_name:'Not allowed'}),(tx)=>tx.update('Volunteers_libraries',1,{credit_balance:99}),(tx)=>tx.update('Persons',5,{role:'Operator'})]){
  const f=fakeConnection();await assert.rejects(createSqlWriteStore(f.connect).transaction(work),/Nothing was saved/);assert(!f.log.some((r)=>/^\s*(INSERT|UPDATE|DELETE)\b/.test(r[1])));assert.deepEqual(f.log.at(-1),['rollback']);
 }
});

test('varchar conversion uses validated target-column collation metadata',async()=>{
 const f=fakeConnection();await createSqlWriteStore(f.connect).transaction((tx)=>tx.insert('Cities',{city_name:'Example'}));assert(f.log.some((r)=>r[1]?.includes('@value COLLATE SQL_Latin1_General_CP1_CI_AS')));
 const invalid=fakeConnection({invalidCollation:true});await assert.rejects(createSqlWriteStore(invalid.connect).transaction((tx)=>tx.insert('Cities',{city_name:'Example'})),/encoding metadata/);assert(!invalid.log.some((r)=>r[1]?.startsWith('INSERT')));
});

test('Librarian SQL decisions retain library and pending predicates in the atomic parameterized UPDATE',async()=>{
 const f=fakeConnection();await createSqlWriteStore(f.connect,{capability:'operator'}).transaction((tx)=>tx.decideService(2,7,40,91));
 const update=f.log.find((r)=>r[1]?.startsWith('UPDATE s SET status_id'));
 assert.match(update[1],/v.library_id=@libraryId AND s.status_id=@pendingStatusId/);assert.match(update[1],/OUTPUT INSERTED.service_id/);
 assert.deepEqual(update[2],{serviceId:2,libraryId:7,pendingStatusId:40,targetStatusId:91});assert.deepEqual(f.log.at(-1),['commit']);
});
test('Librarian SQL decisions roll back on concurrent status change or driver failure',async()=>{
 for(const options of [{decisionChanged:true},{decisionFailure:true}]){
  const f=fakeConnection(options);await assert.rejects(createSqlWriteStore(f.connect,{capability:'operator'}).transaction((tx)=>tx.decideService(2,7,40,91)),(e)=>e.status===409);
  assert.deepEqual(f.log.at(-1),['rollback']);assert(!f.log.some((r)=>r[0]==='commit'));
 }
});
test('write capabilities preserve Admin boundaries and restrict Librarian writes to profiles and decisions',async()=>{
 for(const [mode,work] of [['admin',(tx)=>tx.decideService(2,7,40,91)],['operator',(tx)=>tx.insert('Persons',{first_name:'Unsafe'})],['operator',(tx)=>tx.remove('Operators',12)],['operator',(tx)=>tx.update('Libraries',1,{library_name:'Unsafe'})],['operator',(tx)=>tx.update('Services',2,{status_id:91})]]){
  const f=fakeConnection();await assert.rejects(createSqlWriteStore(f.connect,{capability:mode}).transaction(work));assert(!f.log.some((r)=>/^\s*(INSERT|UPDATE|DELETE)\b/.test(r[1])));assert.deepEqual(f.log.at(-1),['rollback']);
 }
});

const offeringValues={service_name:"Learning'; --",description:'Read and learn',category_id:1,time_credit:2,note:null,status_id:3,created_at:'2026-10-24'};
test('Volunteer SQL offering inserts fixed fields with server-owned membership and identity OUTPUT',async()=>{
 const f=fakeConnection();const id=await createSqlWriteStore(f.connect,{capability:'volunteer'}).transaction((tx)=>tx.offerService(11,3,offeringValues));assert.equal(id,123);
 const insert=f.log.find((r)=>r[1]?.startsWith('INSERT INTO dbo.Services'));
 assert.match(insert[1],/OUTPUT INSERTED.service_id/);assert.match(insert[1],/m.vlid=@membershipId AND v.person_id=@personId/);assert(!insert[1].includes(offeringValues.service_name));assert.deepEqual(insert[2],{...offeringValues,membershipId:3,personId:11});assert.deepEqual(f.log.at(-1),['commit']);
});
test('Volunteer offering rejects changed membership, varchar conversion loss and extra columns with rollback',async()=>{
 for(const options of [{offeringChanged:true},{encodingFailure:true}]){
  const f=fakeConnection(options);await assert.rejects(createSqlWriteStore(f.connect,{capability:'volunteer'}).transaction((tx)=>tx.offerService(11,3,offeringValues)));assert.deepEqual(f.log.at(-1),['rollback']);assert(!f.log.some((r)=>r[0]==='commit'));
 }
 const f=fakeConnection();await assert.rejects(createSqlWriteStore(f.connect,{capability:'volunteer'}).transaction((tx)=>tx.offerService(11,3,{...offeringValues,vlid:2})));assert(!f.log.some((r)=>r[1]?.startsWith('INSERT')));
});
test('Volunteer request UPDATE repeats ownership, library, requester membership and state predicates atomically',async()=>{
 const f=fakeConnection();await createSqlWriteStore(f.connect,{capability:'volunteer'}).transaction((tx)=>tx.decideRequest(3,11,2,40,92,70));
 const update=f.log.find((r)=>r[1]?.startsWith('UPDATE r SET status_id'));
 assert.deepEqual(update[2],{requestId:3,personId:11,libraryId:2,pendingStatusId:40,approvedStatusId:92,targetStatusId:70});
 for(const predicate of ['v.person_id=@personId','m.library_id=@libraryId','r.status_id=@pendingStatusId','s.status_id=@approvedStatusId','um.luid=r.luid AND um.library_id=m.library_id)=1'])assert(update[1].includes(predicate));
 assert.match(update[1],/OUTPUT INSERTED.request_id/);assert(!/UPDATE.*credit_balance|INSERT INTO.*Transactions/.test(update[1]));assert.deepEqual(f.log.at(-1),['commit']);
});
test('Volunteer request compare-and-set failure and SQL error roll back',async()=>{
 for(const options of [{decisionChanged:true},{decisionFailure:true}]){
  const f=fakeConnection(options);await assert.rejects(createSqlWriteStore(f.connect,{capability:'volunteer'}).transaction((tx)=>tx.decideRequest(3,11,1,40,1,70)),(error)=>error.status===409);assert.deepEqual(f.log.at(-1),['rollback']);
 }
});
test('Volunteer SQL capability cannot edit approval, accounts, memberships, references, balances or sessions',async()=>{
 const forbidden=[(tx)=>tx.decideService(2,1,40,1),(tx)=>tx.update('Services',2,{status_id:4}),(tx)=>tx.update('Service_requests',3,{status_id:4}),(tx)=>tx.insert('Services',offeringValues),(tx)=>tx.insert('Persons',{username:'unsafe'}),(tx)=>tx.update('Volunteers_libraries',1,{credit_balance:99}),(tx)=>tx.remove('Services',1),(tx)=>tx.insert('Online_sessions',{session_title:'Unlinked'}),(tx)=>tx.update('Cities',1,{city_name:'Unsafe'}),(tx)=>tx.update('Persons',11,{role:'Admin'})];
 for(const work of forbidden){const f=fakeConnection();await assert.rejects(createSqlWriteStore(f.connect,{capability:'volunteer'}).transaction(work));assert(!f.log.some((r)=>/^\s*(INSERT|UPDATE|DELETE)\b/.test(r[1])));assert.deepEqual(f.log.at(-1),['rollback']);}
 for(const mode of ['admin','operator'])for(const work of [(tx)=>tx.offerService(11,3,offeringValues),(tx)=>tx.decideRequest(3,11,1,40,1,70)]){
  const f=fakeConnection();await assert.rejects(createSqlWriteStore(f.connect,{capability:mode}).transaction(work));assert(!f.log.some((r)=>/^\s*(INSERT|UPDATE|DELETE)\b/.test(r[1])));
 }
});

const serviceRequestValues={request_reason:"Learning'; --",request_date:'2026-10-24',pendingStatusId:92,approvedStatusId:91};
test('Library User SQL request insertion repeats exact account, membership, Approved and active-duplicate guards',async()=>{
 const f=fakeConnection();const id=await createSqlWriteStore(f.connect,{capability:'library-user'}).transaction((tx)=>tx.createServiceRequest(10,9,1,serviceRequestValues));assert.equal(id,123);
 const insert=f.log.find((r)=>r[1]?.startsWith('INSERT INTO dbo.Service_requests'));
 assert.deepEqual(insert[2],{...serviceRequestValues,personId:10,serviceId:9,membershipId:1});assert.match(insert[1],/OUTPUT INSERTED.request_id/);assert(!insert[1].includes(serviceRequestValues.request_reason));
 for(const clause of ['s.status_id=@approvedStatusId','u.person_id=@personId','um.llid=@membershipId','um.library_id=vl.library_id','local_registration.luid=u.luid AND local_registration.library_id=vl.library_id)=1','existing.luid=u.luid','existing.status_id IN (@pendingStatusId,@approvedStatusId)'])assert(insert[1].includes(clause));
 assert(!/UPDATE.*credit_balance|INSERT INTO.*Transactions/.test(insert[1]));assert.deepEqual(f.log.at(-1),['commit']);
});
test('Library User request insertion rolls back on eligibility change, SQL failure, extra fields and encoding loss',async()=>{
 for(const options of [{offeringChanged:true},{failInsert:true},{encodingFailure:true}]){
  const f=fakeConnection(options);await assert.rejects(createSqlWriteStore(f.connect,{capability:'library-user'}).transaction((tx)=>tx.createServiceRequest(10,9,1,serviceRequestValues)));assert.deepEqual(f.log.at(-1),['rollback']);assert(!f.log.some((r)=>r[0]==='commit'));
 }
 const f=fakeConnection();await assert.rejects(createSqlWriteStore(f.connect,{capability:'library-user'}).transaction((tx)=>tx.createServiceRequest(10,9,1,{...serviceRequestValues,luid:16})));assert(!f.log.some((r)=>r[1]?.startsWith('INSERT')));
});
test('Library User capability cannot grant decisions, registrations, balances, sessions or generic request writes',async()=>{
 for(const work of [(tx)=>tx.decideRequest(3,11,1,40,1,70),(tx)=>tx.decideService(1,1,40,1),(tx)=>tx.insert('Service_requests',{service_id:9}),(tx)=>tx.insert('Libraryusers_libraries',{luid:10,library_id:3}),(tx)=>tx.update('Libraryusers_libraries',1,{credit_balance:99}),(tx)=>tx.update('Service_requests',3,{status_id:4}),(tx)=>tx.remove('Service_requests',1),(tx)=>tx.insert('Online_sessions',{session_title:'Unlinked'}),(tx)=>tx.update('Persons',10,{role:'Admin'})]){
  const f=fakeConnection();await assert.rejects(createSqlWriteStore(f.connect,{capability:'library-user'}).transaction(work));assert(!f.log.some((r)=>/^\s*(INSERT|UPDATE|DELETE)\b/.test(r[1])));assert.deepEqual(f.log.at(-1),['rollback']);
 }
 for(const capability of ['admin','operator','volunteer']){const f=fakeConnection();await assert.rejects(createSqlWriteStore(f.connect,{capability}).transaction((tx)=>tx.createServiceRequest(10,9,1,serviceRequestValues)));assert(!f.log.some((r)=>r[1]?.startsWith('INSERT')));}
});

for(const [capability,action,alias]of [
 ['operator',(tx)=>tx.decideService(2,1,40,1),'v'],
 ['volunteer',(tx)=>tx.offerService(11,1,offeringValues),'m'],
 ['volunteer',(tx)=>tx.decideRequest(3,11,1,40,1,70),'um'],
 ['library-user',(tx)=>tx.createServiceRequest(10,9,1,serviceRequestValues),'local_registration'],
])test('session-stage final SQL repeats active membership for '+capability+' '+alias,async()=>{
 const f=fakeConnection({stage:'session-mvp-v1'});await createSqlWriteStore(f.connect,{capability}).transaction(action);
 const sql=f.log.find((r)=>r[0]==='query'&&/^(INSERT|UPDATE) /.test(r[1]))[1];
 assert(sql.includes(alias+'.revoked_at_utc IS NULL'));assert(sql.includes(alias+'.revoked_by_person_id IS NULL'));assert(sql.includes(alias+'.revocation_reason IS NULL'));
 assert(!/UPDATE.*credit_balance|INSERT INTO.*(?:Online_sessions|Transactions|Session_events)/.test(sql));
});
test('Admin reference protection includes the new session agreements without hiding revoked history',async()=>{
 const f=fakeConnection({stage:'session-mvp-v1'});await createSqlWriteStore(f.connect).transaction((tx)=>tx.referenced('Volunteers_libraries',1));
 assert(f.log.some((r)=>r[1]?.includes('SELECT TOP (1) 1 AS in_use FROM [dbo].[Request_session_agreements]')));
});

for(const table of ['Online_sessions','Service_requests','Services','Statuses'])test('desktop reference protection reads the existing bridge for '+table,async()=>{
 const f=fakeConnection({stage:'desktop-bridge-v1',referenceTable:'Sessions_meetings'});
 const found=await createSqlWriteStore(f.connect).transaction(tx=>tx.referenced(table,7));assert.equal(found,true);
 const call=f.log.find(r=>r[1]?.startsWith('SELECT TOP (1) 1 AS in_use FROM [dbo].[Sessions_meetings]'));assert(call);assert.match(call[1],/WITH \(UPDLOCK,HOLDLOCK\)/);assert.equal(call[2].id,7);
});
test('desktop ambiguous bridge history blocks Library User membership removal at the potential library',async()=>{
 const f=fakeConnection({stage:'desktop-bridge-v1',bridgeHistory:true});
 assert.equal(await createSqlWriteStore(f.connect).transaction(tx=>tx.userRequestsAtLibrary(10,2)),true);
 const call=f.log.find(r=>r[1]?.includes('SELECT TOP(1) sm.sr_id'));assert.match(call[1],/bv.library_id=@libraryId OR bv.library_id IS NULL/);assert.deepEqual(call[2],{luid:10,libraryId:2});
});
for(const table of ['Sessions_meetings','Timeslots','Online_sessions','Transactions'])test('desktop does not grant new mutation capabilities: '+table,async()=>{
 for(const work of [tx=>tx.insert(table,{note:'not authorized'}),tx=>tx.update(table,1,{note:'not authorized'}),tx=>tx.remove(table,1)]){
  const f=fakeConnection({stage:'desktop-bridge-v1'});await assert.rejects(createSqlWriteStore(f.connect).transaction(work));assert(!f.log.some(r=>/^\s*(INSERT|UPDATE|DELETE)\b/.test(r[1])));
 }
});
test('desktop existing writes use exact metadata and explicitly supplied notes/status, never unknown default bodies',async()=>{
 const f=fakeConnection({stage:'desktop-bridge-v1'}),store=createSqlWriteStore(f.connect,{capability:'volunteer'});
 await store.transaction(tx=>tx.offerService(11,1,{...offeringValues,note:null}));assert(f.log.some(r=>r[1]?.startsWith('INSERT INTO dbo.Services')));
 const f2=fakeConnection({stage:'desktop-bridge-v1'});
 await assert.rejects(createSqlWriteStore(f2.connect,{capability:'volunteer'}).transaction(tx=>tx.offerService(11,1,{...offeringValues,note:undefined})),/explicit value/);
 assert(!f2.log.some(r=>r[1]?.startsWith('INSERT')));
 const f3=fakeConnection({stage:'desktop-bridge-v1'});await createSqlWriteStore(f3.connect,{capability:'library-user'}).transaction(tx=>tx.createServiceRequest(10,9,1,serviceRequestValues));
 const insert=f3.log.find(r=>r[1]?.startsWith('INSERT INTO dbo.Service_requests'));assert.match(insert[1],/@pendingStatusId,NULL/);assert(!insert[1].includes('DEFAULT'));
});
test('desktop guard retains existing safe Admin reference CRUD and profile updates',async()=>{
 const f=fakeConnection({stage:'desktop-bridge-v1'});
 await createSqlWriteStore(f.connect).transaction(async tx=>{await tx.insert('Cities',{city_name:'Reviewed city'});await tx.update('Persons',5,{first_name:'Reviewed name'});});
 assert(f.log.some(r=>r[1]?.startsWith('INSERT INTO [dbo].[Cities]')));assert(f.log.some(r=>r[1]?.startsWith('UPDATE [dbo].[Persons]')));assert.deepEqual(f.log.at(-1),['commit']);
});


test('Reviewed Phase 8 references are readable by Admin without adding new write permissions',async()=>{
 for(const [referencedTable,column] of [
   ['Libraryusers_libraries','llid'],
   ['Volunteers_libraries','vlid'],
   ['Operators','operator_id'],
 ]){
   const f=fakeConnection({stage:'desktop-attendance-v1',referenceTable:'Session_credit_settlements'});
   const store=createSqlWriteStore(f.connect);
   const found=await store.transaction(tx=>tx.referenced(referencedTable,1));
   assert.equal(found,true,'Historical settlement must block '+referencedTable+' removal');
   const query=f.log.find(item=>item[0]==='query'&&
     item[1].startsWith('SELECT TOP (1) 1 AS in_use FROM [dbo].[Session_credit_settlements]')&&
     item[1].includes('['+column+']=@id'));
   assert(query,'Expected guarded historical FK check for '+referencedTable);
   assert.equal(query[2].id,1);
   assert(!f.log.some(item=>item[0]==='query' && /^\s*(?:DELETE|UPDATE|INSERT)\b/.test(item[1])));
 }
});
test('Reviewed Phase 8 schema cannot write directly to attendance or settlement tables through Admin store',async()=>{
 for(const table of ['Session_attendance','Session_credit_settlements']){
   for(const operation of [
     tx=>tx.insert(table,{credit_amount:1}),
     tx=>tx.update(table,1,{credit_amount:1}),
     tx=>tx.remove(table,1),
   ]){
     const f=fakeConnection({stage:'desktop-attendance-v1'});
     await assert.rejects(createSqlWriteStore(f.connect).transaction(operation));
     assert.equal(f.log.at(-1)[0],'rollback');
     assert(!f.log.some(item=>item[0]==='query'&&/^\s*(?:DELETE|UPDATE|INSERT)\b/.test(item[1])));
   }
 }
});

test('Admin membership removal probes locked historical references and deletes one specific key',async()=>{
 const f=fakeConnection({stage:'desktop-attendance-v1'});
 const store=createSqlWriteStore(f.connect,{logger:{error(){}}});
 await store.transaction(async tx=>{
   assert.equal(await tx.referenced('Libraryusers_libraries',5),false);
   await tx.remove('Libraryusers_libraries',5);
 });
 const probes=f.log.filter(item=>item[0]==='query'&&item[1].startsWith('SELECT TOP (1) 1 AS in_use'));
 assert(probes.length>0);
 assert(probes.every(item=>item[1].includes('WITH (UPDLOCK,HOLDLOCK)')));
 const deletion=f.log.find(item=>item[0]==='query'&&item[1].startsWith('DELETE FROM'));
 assert.match(deletion[1],/OUTPUT DELETED\.\[llid\] AS id/);
 assert.equal(deletion[2].id,5);
 assert.equal(f.log.at(-1)[0],'commit');
});

test('Permission-denied native SQL errors are diagnosed without exposing the driver detail',async()=>{
 const events=[];
 const f=fakeConnection({deleteFailure:{originalError:{info:{number:229}}}});
 const store=createSqlWriteStore(f.connect,{logger:{error(...args){events.push(args);}}});
 await assert.rejects(store.transaction(tx=>tx.remove('Volunteers_libraries',3)),e=>
   e.status===503&&/lacks permission/.test(e.message)&&!/private SQL Server/.test(e.message));
 assert.equal(f.log.at(-1)[0],'rollback');
 assert.equal(events[0][1].number,229);
 assert.equal(events[0][1].capability,'admin');
});

test('Removal cannot report success when DELETE affected no membership',async()=>{
 const changed=fakeConnection({deleteChanged:true});
 await assert.rejects(createSqlWriteStore(changed.connect).transaction(tx=>tx.remove('Operators',12)),e=>e.status===409);
 assert.equal(changed.log.at(-1)[0],'rollback');
});

test('Removing only Sessions_meetings_backup retains exact Phase 7 and Phase 8 admission',()=>{
 const reviewed=stageRecordsets('desktop-participants-v1');
 const noBackup=removeUnusedBackup(reviewed);
 assert.equal(detectStage(reviewed),'desktop-participants-v1');
 assert.equal(detectStage(noBackup),'desktop-participants-v1');
 const attendance=attendanceRecordsets();
 const newAttendance=removeUnusedBackup(attendance);
 assert.equal(verifyAttendanceStage(attendance),'desktop-attendance-v1');
 assert.equal(detectStage(newAttendance),'desktop-participants-v1');
 assert.equal(verifyAttendanceStage(newAttendance),'desktop-attendance-v1');
 for(const mutate of [
   result=>result[0].pop(),
   result=>result[0].push({...result[0][0],table_name:'Unreviewed_Extra_Table'}),
   result=>{result[2][0].delete_action='CASCADE';},
   result=>{result[5][0].can_view_definition=0;},
 ]){
   const changed=removeUnusedBackup(attendance);
   mutate(changed);
   assert.throws(()=>detectStage(changed),/schema review/);
   assert.throws(()=>verifyAttendanceStage(changed),/schema review/);
 }
});

test('Backup-free Phase 8 supports existing admin writes and still denies credit settlement edits',async()=>{
 const f=fakeConnection({stage:'desktop-attendance-no-backup'});
 const store=createSqlWriteStore(f.connect);
 await store.transaction(async tx=>{
   await tx.update('Persons',5,{first_name:'Reviewed admin'});
   assert.equal(await tx.referenced('Libraryusers_libraries',5),false);
 });
 assert.equal(f.log.at(-1)[0],'commit');
 assert(!f.log.some(e=>e[0]==='query' && e[1].includes('Sessions_meetings_backup')));
 const deny=fakeConnection({stage:'desktop-attendance-no-backup'});
 await assert.rejects(createSqlWriteStore(deny.connect).transaction(tx=>
   tx.remove('Session_credit_settlements',7)));
 assert.equal(deny.log.at(-1)[0],'rollback');
});

test('Offline diagnosis recognizes the exact Phase 8 schema with deleted backup',()=>{
 const data=removeUnusedBackup(attendanceRecordsets());
 const report={columns:data[0],indexes:data[1],foreignKeys:data[2],
   checks:data[3],triggers:data[4],context:data[5][0]};
 const result=diagnoseSchema(report);
 assert.equal(result.accepted,true);
 assert.equal(result.recognizedStage,'desktop-participants-v1');
 assert.equal(result.comparedWith,'desktop-attendance-v1');
 assert.deepEqual(result.tables.missing,[]);
 assert(Object.values(result.differences).every(items=>items.length===0));
});

test('Backup-free Phase 8 offline diagnostics compares against the current contract when an index drifts',()=>{
 const data=removeUnusedBackup(attendanceRecordsets());
 const report={columns:data[0],indexes:data[1],foreignKeys:data[2],
   checks:data[3],triggers:data[4],context:data[5][0]};
 report.indexes[0].is_unique=!report.indexes[0].is_unique;
 const result=diagnoseSchema(report);
 assert.equal(result.accepted,false);
 assert.equal(result.comparedWith,'desktop-attendance-v1');
 assert(result.differences.indexes.length>=1);
 assert.equal(result.tables.missing.length,0);
});
