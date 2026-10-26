const {test}=require('node:test'),assert=require('node:assert/strict');const fs=require('node:fs'),path=require('node:path');
const {makeSessionAppFixture}=require('../fixtures/session-app');const {createSessionRepository,SESSION_CTE,REQUEST_SOURCE}=require('../backend/sessions/repository');
const {source}=require('../backend/database/contracts/participants-source');const {contract}=require('../backend/sessions/proposed-contract');
const {detectStage,verifyParticipantFixture}=require('../backend/database/stages');const {stageReport}=require('../fixtures/schema-stages');
const {assertCandidate}=require('../backend/sessions/schema-contract');const {createSqlSessionAdapter,definitionHash,candidateDefinition}=require('../backend/sessions/sql-adapter');
const {sessionScope}=require('../backend/admin/session-scope');const {artifacts}=require('../scripts/prepare-session-writer');
const list=(f,role,personId,id=1)=>f.sessionRepository.list({role,personId,libraryId:1},{id,page:1,pageSize:20});
test('current session code uses only the participant/request relationship and never the backup',()=>{
 const files=['backend/sessions/repository.js','backend/sessions/proposed-writer.js','backend/sessions/proposed-contract.js','backend/sessions/sql-adapter.js','backend/database/proposals/create-group-online-session.sql','fixtures/session-app.js','fixtures/session-creation-app.js'];
 for(const file of files){const text=fs.readFileSync(path.join(__dirname,'..',file),'utf8');assert.doesNotMatch(text,/Sessions_meetings|Sessions_meetings_backup|\bos\.request_id\b|\bsm\.service_id\b/i,file);}
 assert.match(SESSION_CTE,/FROM dbo.Session_participants sm/);assert.match(SESSION_CTE,/ar.request_id=sm.REQUEST_ID/);assert.match(REQUEST_SOURCE,/JOIN dbo.Services s ON s.service_id=r.service_id/);
 const procedure=candidateDefinition();assert.match(procedure,/INSERT dbo.Session_participants\(REQUEST_ID,SESSION_ID\)/);assert.match(procedure,/OUTPUT INSERTED.PARTICIPANT_ID,INSERTED.REQUEST_ID/);
 assert.doesNotMatch(Object.values(artifacts()).join('\n'),/Sessions_meetings|CREATE TABLE \[dbo\]\.\[Session_participants\]|DROP TABLE \[dbo\]\.\[Session_participants\]/);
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
test('backup-named rows never authorize a session or become an assignment fallback',async()=>{
 const f=makeSessionAppFixture();f.store.state.Sessions_meetings_backup=structuredClone(f.store.state.Session_participants);f.store.state.Session_participants=[];
 for(const [role,personId]of [['Admin',5],['Operator',12],['Volunteer',11],['Library User',10]])assert.equal((await list(f,role,personId)).rows.length,0);
 assert.deepEqual((await f.sessionRepository.planningOptions({role:'Volunteer',personId:11,libraryId:1})).requests.filter(r=>[21,22].includes(r.request_id)).map(r=>r.request_id),[21,22]);
});
test('synthetic participant metadata is never production-admitted or a writer approval',async()=>{
 const report=stageReport('desktop-participants-v1');assert.equal(verifyParticipantFixture(report),'desktop-participants-v1');assert.throws(()=>detectStage(report));
 const repo=createSessionRepository({inspect:async()=>report,query:()=>assert.fail('unreviewed source must not read records')});assert.equal((await repo.list({role:'Volunteer',personId:11})).available,false);
 assert.throws(()=>assertCandidate([]),/fresh reviewed/);
 let connected=false;const adapter=createSqlSessionAdapter({capabilities:{sessions:true},boundaryApproval:{approved:true,definitionSha256:definitionHash(candidateDefinition())},targetContract:contract,connect:()=>{connected=true;}});
 assert.equal(adapter.available,false);await assert.rejects(adapter.commit({}, {}, ''),e=>e.status===405);assert.equal(connected,false);
 const backup=structuredClone(report);backup.columns.push({schema_name:'dbo',table_name:'Sessions_meetings_backup',column_name:'UNREVIEWED'});assert.throws(()=>verifyParticipantFixture(backup));
});
test('metadata-only path discovery follows Online_sessions to participant/request/service, not a copied service column',()=>{
 const result=sessionScope(stageReport('desktop-participants-v1'));assert.equal(result.available,true);assert.deepEqual(result.path,['Online_sessions','Session_participants','Service_requests','Services']);assert.match(result.from,/\[REQUEST_ID\]/);assert.doesNotMatch(result.from,/Sessions_meetings/);
});
