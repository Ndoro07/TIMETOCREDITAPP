// Fake driver only. This file does not load a native SQL driver or open a database.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createSqlSessionAdapter,definitionHash,candidateDefinition,SECURE_BOUNDARY_QUERY,PROCEDURE}=require('../backend/sessions/sql-adapter');
const {assertCandidate}=require('../backend/sessions/schema-contract');
const {contract}=require('../backend/sessions/proposed-contract');const {SCHEMA_QUERY}=require('../backend/database/schema');
const {plan}=require('../fixtures/session-app');const {REQUEST_SOURCE}=require('../backend/sessions/repository');
const {sqlArtifactText}=require('../scripts/sql-artifact-text');
const approval={approved:true,definitionSha256:definitionHash(candidateDefinition())},key='13769050-e69b-4b62-bc72-4fd362e7ad86',context={role:'Volunteer',personId:11,libraryId:1};
function fake({mutateBoundary,metadataDrift=false,lock=-0,failExecute=false,failCommit=false,invalidResult=false,statuses=[{status_id:1,status_name:'Scheduled'},{status_id:4,status_name:'Approved, Awaiting Scheduled Session'}]}={}){
 const events=[],inputs={};let executed=0;
 const boundary=[[
  {definition:candidateDefinition(),can_execute:1,is_owner:0,is_sysadmin:0,database_control:0,schema_alter:0,procedure_alter:0,procedure_control:0,database_impersonate:0,dbo_impersonate:0}
 ],[{name:'@person_id',type_name:'int',max_length:4,is_output:false},{name:'@operation_key',type_name:'uniqueidentifier',max_length:16,is_output:false},{name:'@payload',type_name:'nvarchar',max_length:-1,is_output:false}],['Online_sessions','Session_participants','Session_schedules','Session_request_bindings'].map(table_name=>({table_name,can_insert:0,can_update:0,can_delete:0}))];
 mutateBoundary?.(boundary);
 class Transaction{on(_event,cb){this.rollbackEvent=cb;}async begin(level){events.push(['begin',level]);}async commit(){events.push(['commit']);if(failCommit)throw Error('Uncertain commit');}async rollback(){events.push(['rollback']);this.rollbackEvent();}}
 class Request{input(name,type,value){inputs[name]={type,value};return this;}
  async query(sql){events.push(['query',sql]);
   if(sql.includes('sp_getapplock'))return {recordsets:[[{result:lock}]]};
   if(sql===SCHEMA_QUERY){const c=structuredClone(contract);if(metadataDrift)c.columns.pop();return {recordsets:[c.columns,c.indexes,c.foreignKeys,c.checks,c.triggers,[{database_name:'TIMETOCREDITDB',can_view_definition:1}]]};}
   if(sql===SECURE_BOUNDARY_QUERY)return {recordsets:boundary};
   if(sql.startsWith('SELECT status_id,status_name'))return {recordsets:[statuses]};
   if(sql.includes('FROM dbo.Timeslots'))return {recordsets:[[{slot_id:1,timeslot:'10:00'},{slot_id:3,timeslot:'12:00'}]]};
   throw Error('Unexpected SQL');
  }
  async execute(name){executed++;assert.equal(name,PROCEDURE);events.push(['execute',name]);if(failExecute)throw Object.assign(Error('SQL conflict'),{number:2627});return {recordsets:[[{created:true,replayed:false,session_id:42,status_id:1,session_title:'Group',linked_requests:invalidResult?1:2}]]};}
 }
 const connect=async work=>work({}, {Transaction,Request,Int:'int',UniqueIdentifier:'uuid',NVarChar:n=>'nvarchar('+n+')',MAX:'MAX',ISOLATION_LEVEL:{SERIALIZABLE:4}});
 return {adapter:createSqlSessionAdapter({connect,capabilities:{sessions:true},boundaryApproval:approval,targetContract:{fixture_only:false},verifyTarget:sets=>assertCandidate(sets,contract)}),events,inputs,executed:()=>executed};
}
test('native adapter stays closed before opening a connection unless both approvals exist',async()=>{
 for(const options of [{},{capabilities:{sessions:true}},{boundaryApproval:approval}]){
  let connected=false;const adapter=createSqlSessionAdapter({...options,connect:async()=>{connected=true;}});assert.equal(adapter.available,false);await assert.rejects(adapter.commit(context,plan(),key),e=>e.status===405);assert.equal(connected,false);
 }
});
test('guarded adapter executes the pinned procedure with typed parameters and returns only after commit',async()=>{
 const f=fake(),result=await f.adapter.commit(context,plan(),key);assert.equal(result.session.session_id,42);assert.equal(result.session.status_id,1);assert.equal(f.executed(),1);
 assert.deepEqual(f.events[0],['begin',4]);assert.deepEqual(f.events.at(-1),['commit']);assert.equal(f.inputs.person_id.value,11);assert.equal(f.inputs.operation_key.value,key);assert.equal(f.inputs.operation_key.type,'uuid');assert.deepEqual(JSON.parse(f.inputs.payload.value).request_ids,[21,22]);
 assert.ok(f.events.filter(e=>e[0]==='query').every(e=>!/^\s*(INSERT|UPDATE|DELETE|ALTER|CREATE)/i.test(e[1])));
});
for(const [name,options]of [
 ['schema drift',{metadataDrift:true}],['busy common lock',{lock:-1}],['missing execute',{mutateBoundary:b=>{b[0][0].can_execute=0;}}],
 ['owner principal',{mutateBoundary:b=>{b[0][0].is_owner=1;}}],['broad control',{mutateBoundary:b=>{b[0][0].database_control=1;}}],
 ['unknown permissions',{mutateBoundary:b=>{b[2][0].can_insert=null;}}],['direct insert grant',{mutateBoundary:b=>{b[2][0].can_insert=1;}}],
 ['module tampering',{mutateBoundary:b=>{b[0][0].definition+=' -- changed';}}],['parameter drift',{mutateBoundary:b=>{b[1][2].max_length=4000;}}],
 ['wrong Scheduled ID',{statuses:[{status_id:99,status_name:'Scheduled'},{status_id:4,status_name:'Approved'}]}]
])test('adapter rejects '+name+' before procedure execution',async()=>{const f=fake(options);await assert.rejects(f.adapter.commit(context,plan(),key));assert.equal(f.executed(),0);assert.deepEqual(f.events.at(-1),['rollback']);});
for(const [name,options]of [['constraint failure',{failExecute:true}],['invalid result',{invalidResult:true}],['commit uncertainty',{failCommit:true}]])test('adapter rolls back and exposes no success after '+name,async()=>{const f=fake(options);await assert.rejects(f.adapter.commit(context,plan(),key));assert.deepEqual(f.events.at(-1),['rollback']);});
test('procedure review artifact reuses exact eligibility SQL and contains one session insert, no credit writes or internal commit',()=>{
 const sql=candidateDefinition();
 // Windows checkouts may use CRLF for JavaScript but LF for the reviewed SQL artifact.
 // Normalize only line endings; all SQL tokens, predicates and whitespace stay exact.
 assert.ok(sqlArtifactText(sql).includes(sqlArtifactText(REQUEST_SOURCE)));
 assert.equal((sql.match(/INSERT dbo.Online_sessions\(/g)||[]).length,1);assert.equal((sql.match(/INSERT dbo.Session_participants\(/g)||[]).length,1);assert.match(sql,/OUTPUT INSERTED.session_id/);assert.match(sql,/IF @existing_owner<>@person_id OR @existing_hash<>@hash/);assert.doesNotMatch(sql,/\bCOMMIT\b|UPDATE\s+dbo|INSERT\s+dbo\.(Transactions|Session_participations)/i);
 // Convert the checked-out file to LF *before* producing the CRLF variant.
 // Otherwise a Windows CRLF checkout becomes CRCRLF and hashes differently.
 const lf=sqlArtifactText(sql),crlf=lf.replace(/\n/g,'\r\n');
 assert.equal(definitionHash(lf),definitionHash(crlf));
 assert.equal(definitionHash(sql),definitionHash(lf));
});

test('exact SQL eligibility text comparison is invariant to Windows line endings',()=>{
 const sql=sqlArtifactText(candidateDefinition()),source=sqlArtifactText(REQUEST_SOURCE);
 assert.ok(sql.includes(source));
 assert.ok(sqlArtifactText(sql.replace(/\n/g,'\r\n')).includes(sqlArtifactText(source.replace(/\n/g,'\r\n'))));
 const altered=source.replace('/*active:um*/','/*active:untrusted*/');
 assert.notEqual(altered,source);
 assert.equal(sql.includes(altered),false);
});
