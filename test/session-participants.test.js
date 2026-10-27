const {test}=require('node:test'),assert=require('node:assert/strict');const fs=require('node:fs'),path=require('node:path');
const {makeSessionAppFixture}=require('../fixtures/session-app');const {createSessionRepository,SESSION_CTE,REQUEST_SOURCE}=require('../backend/sessions/repository');
const {source}=require('../backend/database/contracts/participants-source');const {contract}=require('../backend/sessions/proposed-contract');
const {detectStage,verifyParticipantFixture}=require('../backend/database/stages');const {stageReport}=require('../fixtures/schema-stages');
const {assertCandidate}=require('../backend/sessions/schema-contract');const {createSqlSessionAdapter,definitionHash,candidateDefinition}=require('../backend/sessions/sql-adapter');
const {sessionScope}=require('../backend/admin/session-scope');const {artifacts}=require('../scripts/prepare-session-writer');
const list=(f,role,personId,id=1)=>f.sessionRepository.list({role,personId,libraryId:1},{id,page:1,pageSize:20});
test('session reads use the verified participant column casing without relying on catalog collation',async()=>{
 const f=makeSessionAppFixture();
 await list(f,'Library User',10);
 await f.sessionRepository.planningOptions({role:'Volunteer',personId:11,libraryId:1});
 const columns=new Set(['PARTICIPANT_ID','SESSION_ID','REQUEST_ID']);
 const aliases=new Set();
 // SQLite is case-insensitive for identifiers; check the actual emitted SQL too.
 for(const {sql}of f.observed.calls)for(const [,alias]of sql.matchAll(/(?:FROM|JOIN) dbo\.Session_participants (\w+)/g)){
  aliases.add(alias);
  for(const [,column]of sql.matchAll(new RegExp('\\b'+alias+'\\.(\\w+)','g')))assert.ok(columns.has(column),alias+'.'+column);
 }
 assert.deepEqual([...aliases].sort(),['assigned','dirty','duplicate_assignment','existing','sm']);
});
test('current session code uses only the participant/request relationship and never the backup',()=>{
 const files=['backend/sessions/repository.js','backend/sessions/proposed-writer.js','backend/sessions/proposed-contract.js','backend/sessions/sql-adapter.js','backend/database/proposals/create-group-online-session.sql','fixtures/session-app.js','fixtures/session-creation-app.js'];
 for(const file of files){const text=fs.readFileSync(path.join(__dirname,'..',file),'utf8');assert.doesNotMatch(text,/Sessions_meetings|Sessions_meetings_backup|\bos\.request_id\b|\bsm\.service_id\b/i,file);}
 assert.match(SESSION_CTE,/FROM dbo.Session_participants sm/);assert.match(SESSION_CTE,/ar.request_id=sm.REQUEST_ID/);assert.match(REQUEST_SOURCE,/JOIN dbo.Services s ON s.service_id=r.service_id/);
 const procedure=candidateDefinition();assert.match(procedure,/INSERT dbo.Session_participants\(REQUEST_ID,SESSION_ID\)/);assert.match(procedure,/OUTPUT INSERTED.PARTICIPANT_ID,INSERTED.REQUEST_ID/);
 assert.doesNotMatch(Object.entries(artifacts()).filter(([name])=>name.endsWith('.sql')).map(([,text])=>text).join('\n'),/Sessions_meetings|CREATE TABLE \[dbo\]\.\[Session_participants\]|DROP TABLE \[dbo\]\.\[Session_participants\]/);
 assert.match(artifacts()['001-up.sql'],/Not deployable: no reviewed participant metadata/);
});
test('fixture participant rows contain exactly the three declared relationship fields',()=>{
 const f=makeSessionAppFixture();for(const row of f.store.state.Session_participants)assert.deepEqual(Object.keys(row).sort(),['participant_id','request_id','session_id']);
 assert.ok(!source.columns.some(c=>c.table_name==='Online_sessions'&&c.column_name.toLowerCase()==='request_id'));assert.equal(source.fixture_only,true);
});
test('missing, orphaned, duplicate and mixed-service participant rows deny the entire session',async()=>{
 for(const mutate of [s=>{s.Session_participants[0].request_id=null;},s=>{s.Session_participants[0].request_id=99999;},s=>{s.Session_participants.push({...s.Session_participants[0],participant_id:500});},s=>{s.Session_participants.push({participant_id:500,session_id:1,request_id:9});},s=>{s.Session_participants.push({participant_id:500,session_id:1,request_id:5});}]){
  const f=makeSessionAppFixture();mutate(f.store.state);for(const [role,personId]of [['Admin',5],['Operator',12],['Volunteer',11],['Library User',10]])assert.equal((await list(f,role,personId)).rows.length,0);
 }
});
test('a request assigned to two sessions makes both sessions unavailable to every role',async()=>{
 const f=makeSessionAppFixture();
 f.store.state.Session_participants.push({participant_id:500,session_id:3,request_id:1});
 for(const [role,personId]of [['Admin',5],['Operator',12],['Volunteer',11],['Library User',10],['Library User',16]]){
  for(const id of [1,3])assert.equal((await list(f,role,personId,id)).rows.length,0,role+' session '+id);
 }
});
test('backup-named rows never authorize a session or become an assignment fallback',async()=>{
 const f=makeSessionAppFixture();f.store.state.Sessions_meetings_backup=structuredClone(f.store.state.Session_participants);f.store.state.Session_participants=[];
 for(const [role,personId]of [['Admin',5],['Operator',12],['Volunteer',11],['Library User',10]])assert.equal((await list(f,role,personId)).rows.length,0);
 assert.deepEqual((await f.sessionRepository.planningOptions({role:'Volunteer',personId:11,libraryId:1})).requests.filter(r=>[21,22].includes(r.request_id)).map(r=>r.request_id),[21,22]);
});
test('synthetic participant metadata is never production-admitted or a writer approval',async()=>{
 const report=stageReport('desktop-participants-fixture-v1');assert.equal(verifyParticipantFixture(report),'desktop-participants-fixture-v1');assert.throws(()=>detectStage(report));
 const repo=createSessionRepository({inspect:async()=>report,query:()=>assert.fail('unreviewed source must not read records')});assert.equal((await repo.list({role:'Volunteer',personId:11})).available,false);
 assert.throws(()=>assertCandidate([]),/fresh reviewed/);
 let connected=false;const adapter=createSqlSessionAdapter({capabilities:{sessions:true},boundaryApproval:{approved:true,definitionSha256:definitionHash(candidateDefinition())},targetContract:contract,connect:()=>{connected=true;}});
 assert.equal(adapter.available,false);await assert.rejects(adapter.commit({}, {}, ''),e=>e.status===405);assert.equal(connected,false);
 const backup=structuredClone(report);backup.columns.push({schema_name:'dbo',table_name:'Sessions_meetings_backup',column_name:'UNREVIEWED'});assert.throws(()=>verifyParticipantFixture(backup));
});
test('metadata-only path discovery follows Online_sessions to participant/request/service, not a copied service column',()=>{
 const result=sessionScope(stageReport('desktop-participants-fixture-v1'));assert.equal(result.available,true);assert.deepEqual(result.path,['Online_sessions','Session_participants','Service_requests','Services']);assert.match(result.from,/\[REQUEST_ID\]/);assert.doesNotMatch(result.from,/Sessions_meetings/);
});

test('verified partial definitions retain exact columns, defaults and participant keys without production approval',()=>{
 const verified=require('../backend/database/contracts/participants-verified-partial.json');
 assert.equal(verified.complete,false);assert.equal(source.fixture_only,true);assert.equal(contract.fixture_only,true);
 for(const [table_name,table]of Object.entries(verified.tables)){
  const actual=source.columns.filter(c=>c.table_name===table_name);
  assert.deepEqual(actual.map(c=>c.column_name),table.columns.map(c=>c.column_name));
  for(const fact of table.columns){const row=actual.find(c=>c.column_name===fact.column_name);
   for(const key of ['type_name','max_length','is_nullable','is_identity'])if(Object.hasOwn(fact,key))assert.equal(row[key],fact[key],table_name+'.'+fact.column_name+'.'+key);
   if(Object.hasOwn(fact,'default_value'))assert.equal(row.has_default,1);
  }
 }
 assert.equal(verified.tables.Online_sessions.columns.find(c=>c.column_name==='status_id').default_value,1);
 for(const table of ['Online_sessions','Service_requests'])assert.equal(verified.tables[table].columns.find(c=>c.column_name==='note').default_value,'N/A');
 const participant=verified.tables.Session_participants;
 assert.deepEqual(participant.columns[0],{column_name:'PARTICIPANT_ID',type_name:'int',is_nullable:false,is_identity:true,identity_seed:1,identity_increment:1});
 const indexes=source.indexes.filter(i=>i.table_name==='Session_participants');
 assert.deepEqual(indexes.filter(i=>i.is_primary_key).map(i=>[i.index_name,i.column_name]),[['PK__Session___AD7E5E38D5C095B0','PARTICIPANT_ID']]);
 assert.deepEqual(indexes.filter(i=>i.is_unique_constraint).map(i=>[i.index_name,i.column_name,i.key_ordinal]),[['UQ_Session_Request','SESSION_ID',1],['UQ_Session_Request','REQUEST_ID',2]]);
 assert.deepEqual(source.foreignKeys.filter(f=>f.source_table==='Session_participants').map(f=>[f.constraint_name,f.source_column,f.target_table,f.target_column]).sort(),[
  ['FK_Participants_Request','REQUEST_ID','Service_requests','request_id'],['FK_Participants_Session','SESSION_ID','Online_sessions','session_id']]);
 assert.ok(!source.columns.some(c=>c.table_name==='Sessions_meetings'));
 assert.equal(source.columns.filter(c=>c.table_name==='Sessions_meetings_backup').length,6);
 // The exact fixture matcher still rejects missing/extra keys: no permissive subset admission.
 for(const mutate of [r=>{r.indexes=r.indexes.filter(i=>i.index_name!=='UQ_Session_Request');},r=>{r.foreignKeys.push({...r.foreignKeys.find(f=>f.source_table==='Session_participants'),constraint_name:'duplicate_fk'});},r=>{r.columns.find(c=>c.table_name==='Session_participants').is_identity=false;}]){
  const report=stageReport('desktop-participants-fixture-v1');mutate(report);assert.throws(()=>verifyParticipantFixture(report));
 }
});
