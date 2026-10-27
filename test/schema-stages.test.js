const {test}=require('node:test');
const assert=require('node:assert/strict');
const {stageReport,stageRecordsets}=require('../fixtures/schema-stages');
const {detectStage,definitionMetadata,opaqueDefinitionHash,scopeSql,activeMembership}=require('../backend/database/stages');
const {expressionHash}=require('../backend/database/sql-expression');
const {createReadQuery}=require('../backend/database/read-query');
const {createAdminRepository}=require('../backend/admin/repository');
const {createOperatorRepository}=require('../backend/operator/repository');
const {createVolunteerRepository}=require('../backend/volunteer/repository');
const {createLibraryUserRepository}=require('../backend/library-user/repository');
const {artifacts}=require('../scripts/prepare-session-migration');
const fs=require('node:fs');const path=require('node:path');
for(const stage of ['baseline-v1','session-mvp-v1'])test('recognizes exact complete '+stage+' regardless of metadata order',()=>{
 const report=stageReport(stage);for(const key of ['columns','indexes','foreignKeys','checks','triggers'])report[key].reverse();
 assert.equal(detectStage(report),stage);assert.equal(detectStage(definitionMetadata(report)),stage);
});
const mutations={
 'missing column':r=>r.columns.pop(), 'unknown column':r=>r.columns.push({...r.columns[0],column_name:'unexpected'}),
 'unknown schema/table':r=>r.columns[0].schema_name='unreviewed', 'changed nullability':r=>r.columns[0].is_nullable=true,
 'default on old column':r=>r.columns[0].has_default=1, 'missing index':r=>r.indexes.pop(),
 'extra index':r=>r.indexes.push({...r.indexes[0],index_name:'unreviewed'}), 'nonunique candidate':r=>r.indexes.find(i=>i.index_name.startsWith('UX_')).is_unique=false,
 'disabled index':r=>r.indexes[0].is_disabled=true, 'wrong key order':r=>r.indexes.find(i=>i.key_ordinal===2).key_ordinal=3,
 'wrong filter':r=>r.indexes.find(i=>i.has_filter).filter_definition='llid IS NULL',
 'missing FK':r=>r.foreignKeys.pop(), 'untrusted FK':r=>r.foreignKeys[0].is_not_trusted=true,
 'cascading FK':r=>r.foreignKeys[0].delete_action='CASCADE', 'changed FK column':r=>r.foreignKeys[0].target_column='other',
 'missing check':r=>r.checks.pop(), 'disabled check':r=>r.checks[0].is_disabled=true,
 'untrusted check':r=>r.checks[0].is_not_trusted=true, 'weakened check':r=>r.checks[0].definition+=' OR 1=1',
 'wrong Boolean precedence':r=>r.checks[0].definition='revoked_at_utc IS NULL OR revoked_by_person_id IS NULL AND revocation_reason IS NULL',
 'unknown trigger':r=>r.triggers.push({schema_name:'dbo',table_name:'Persons',trigger_name:'unexpected',is_disabled:true}),
 'incomplete visibility':r=>r.context.can_view_definition=0, 'wrong database':r=>r.context.database_name='OtherDB',
 'typed date scale changed':r=>r.columns.find(c=>c.column_name==='starts_at').scale=7,
};
for(const[name,mutate]of Object.entries(mutations))test('complete-stage detection rejects '+name,()=>{const r=stageReport('session-mvp-v1');mutate(r);assert.throws(()=>detectStage(r),e=>e.status===503);});
test('every prefix of the additive column list fails until the entire reviewed stage exists',()=>{
 const base=stageReport(),next=stageReport('session-mvp-v1');
 const extra=next.columns.filter(c=>!base.columns.some(b=>b.table_name===c.table_name&&b.column_name===c.column_name));
 for(let i=1;i<=extra.length;i++)assert.throws(()=>detectStage({...base,columns:[...base.columns,...extra.slice(0,i)]}),e=>e.status===503);
});
test('expression hashes accept server formatting and IN expansion, preserve strings and Boolean precedence',()=>{
 assert.equal(expressionHash("[status] IN ('A','B') AND [revision] > 0"),expressionHash("(([status]='A' OR [status]='B') AND [revision]>(0))"));
 assert.notEqual(expressionHash('a=1 AND (b=2 OR c=3)'),expressionHash('(a=1 AND b=2) OR c=3'));
 assert.notEqual(expressionHash("x='A B'"),expressionHash("x='AB'"));
 for(const bad of ['x=1; DROP TABLE Persons','x = 1 -- ignore','some_unknown_function(x)=1'])assert.throws(()=>expressionHash(bad));
});
test('fresh exports hash check/filter definitions without retaining their SQL bodies',()=>{
 const raw=stageReport('desktop-bridge-v1'),defaulted=raw.columns.find(c=>c.has_default===1);
 defaulted.default_definition="(N'PRIVATE DEFAULT')";
 const report=definitionMetadata(raw);
 assert(report.checks.every(c=>/^[0-9a-f]{64}$/.test(c.definition_hash)&&!Object.hasOwn(c,'definition')));
 assert(report.indexes.every(i=>!Object.hasOwn(i,'filter_definition')));
 assert.equal(defaulted.default_definition_hash,undefined);
 const exported=report.columns.find(c=>c.table_name===defaulted.table_name&&c.column_name===defaulted.column_name);
 assert.equal(exported.default_definition_hash,opaqueDefinitionHash("(N'PRIVATE DEFAULT')"));assert(!Object.hasOwn(exported,'default_definition'));
 assert(!JSON.stringify(report).includes('PRIVATE DEFAULT'));
 assert.equal(detectStage(report),'desktop-bridge-v1');
});
test('active membership denies partial/revoked rows and keeps exact other-library ownership',()=>{
 const active={llid:1,library_id:1,revoked_at_utc:null,revoked_by_person_id:null,revocation_reason:null};
 assert(activeMembership(active,'session-mvp-v1'));
 for(const change of [{revoked_at_utc:new Date()},{revoked_by_person_id:5},{revocation_reason:'Removed'}])assert(!activeMembership({...active,...change},'session-mvp-v1'));
 assert(!activeMembership({llid:1},'session-mvp-v1'));assert(activeMembership({llid:1},'baseline-v1'));
 assert.throws(()=>activeMembership(active,'unknown'));
});
function captureReader(stage){
 const queries=[];let metadata=stageRecordsets(stage);
 const sql={Int:'int',MAX:'max',NVarChar:()=> 'nvarchar',ISOLATION_LEVEL:{READ_COMMITTED:'read-committed'}};
 const events=[];
 sql.Transaction=class{on(){} async begin(level){events.push(level);}async commit(){events.push('commit');}async rollback(){events.push('rollback');}};
 sql.Request=class{constructor(){this.params={};}input(k,_type,v){this.params[k]=v;return this;}async query(sql){if(sql.includes('sp_getapplock')){assert.match(sql,/@LockMode='Shared'/);return{recordsets:[[{result:0}]]};}if(sql.includes('sys.columns'))return{recordsets:metadata};queries.push({sql,params:this.params});return{recordsets:[[{total:0}],[]]};}};
 const query=createReadQuery(async(work)=>work({},sql));
 return{queries,events,query,breakSchema(){metadata[0].pop();}};
}
for(const stage of ['baseline-v1','session-mvp-v1'])test('guarded production reader compiles membership predicates only for '+stage,async()=>{
 const f=captureReader(stage);await f.query('SELECT * FROM Libraryusers_libraries m WHERE m.llid=@id /*active:m*/;',{id:7});
 assert.equal(f.queries[0].params.id,7);assert(!f.queries[0].sql.includes('/*active:'));
 assert.equal(f.queries[0].sql.includes('m.revoked_at_utc IS NULL'),stage==='session-mvp-v1');
 f.breakSchema();await assert.rejects(f.query('SELECT * FROM Persons;'),e=>e.status===503);assert.equal(f.queries.length,1);assert.equal(f.events.at(-1),'rollback');
 assert.throws(()=>scopeSql('WHERE 1=1 /*active:invalid alias*/',stage));
});
test('real repository SQL has active predicates on all member/action surfaces, while Admin history stays scoped',async()=>{
 const f=captureReader('session-mvp-v1');const options={page:1,pageSize:20};
 const volunteer=createVolunteerRepository({query:f.query});for(const resource of ['services','requests','credits'])await volunteer.list(resource,11,null,options);
 for(const call of f.queries){assert.match(call.sql,/m.revoked_at_utc IS NULL/);if(call.sql.includes('can_decide'))assert.match(call.sql,/um.revoked_at_utc IS NULL/);}
 f.queries.length=0;const user=createLibraryUserRepository({query:async(sql,p)=>sql==='SELECT status_id,status_name FROM dbo.Statuses;'?[[{status_id:4,status_name:'Approved'}]]:f.query(sql,p)});
 for(const resource of ['services','requests','credits'])await user.list(resource,10,null,options);
 for(const call of f.queries){assert.match(call.sql,/um.revoked_at_utc IS NULL/);if(call.sql.includes('dbo.Services'))assert.match(call.sql,/vl.revoked_at_utc IS NULL/);}
 f.queries.length=0;const librarian=createOperatorRepository({query:f.query});for(const resource of ['members','volunteers','services'])await librarian.list(resource,1,options);
 for(const call of f.queries)assert.match(call.sql,/revoked_at_utc IS NULL/);
 const admin=createAdminRepository({query:f.query});await admin.list('users',1,options);assert.match(f.queries.at(-1).sql,/m.revoked_at_utc IS NULL/);
 await admin.list('services',1,options);assert.match(f.queries.at(-1).sql,/v.library_id=@libraryId/);assert.match(f.queries.at(-1).sql,/owner_membership_state/);
});
test('Admin reporting never auto-activates on a trusted session FK or environment toggle',async()=>{
 process.env.PHASE7_SESSION_REPORTING='true';
 const repo=createAdminRepository({query:async()=>assert.fail('No session query allowed'),inspect:async()=>stageReport('session-mvp-v1')});
 const result=await repo.list('sessions',1,{page:1,pageSize:20,id:1});assert.equal(result.available,false);assert.deepEqual(result.rows,[]);assert.equal(result.total,null);
 const flags=require('../backend/config/phase7');assert(Object.isFrozen(flags));assert(Object.values(flags).every(v=>v===false));delete process.env.PHASE7_SESSION_REPORTING;
});
test('migration review artifacts match the contract and have no implicit commit, backfill, reference initialization or financial structures',()=>{
 for(const[name,text]of Object.entries(artifacts())){
  assert.equal(require('../scripts/sql-artifact-text').sqlArtifactText(fs.readFileSync(path.join(__dirname,'../migrations/phase7-session-mvp',name),'utf8')),text);
  assert.match(text,/@@TRANCOUNT <> 1/);assert.match(text,/P7_MIGRATION_APPROVAL/);assert.match(text,/APPLOCK_MODE/);
  const statements=text.split('\n').filter(l=>!l.trim().startsWith('--')).join('\n');
  assert(!/\b(?:COMMIT|TRUNCATE|MERGE)\b|INSERT\s+INTO|UPDATE\s+(?:dbo|\[dbo\])|Credit_accounts|Credit_ledger_entries/.test(statements));
 }
 assert.match(artifacts()['001-down-empty-only.sql'],/revoked_at_utc\] IS NOT NULL/);
 assert.equal((artifacts()['001-up.sql'].match(/CREATE TABLE/g)||[]).length,3);
});

test('login identity SQL also passes through stage detection and filters both membership branches',async()=>{
 const {createIdentityRepository}=require('../backend/database/identity');const f=captureReader('session-mvp-v1');
 const repo=createIdentityRepository(f.query);await repo.findByUsername("name';--");assert(!f.queries[0].sql.includes("name';--"));assert.equal(f.queries[0].params.username,"name';--");
 await repo.loadIdentity(10);const sql=f.queries.at(-1).sql;
 assert.equal((sql.match(/m.revoked_at_utc IS NULL/g)||[]).length,2);assert.match(sql,/FROM Operators o JOIN Libraries/);assert.match(sql,/FROM Itadmins a JOIN Libraries/);
 f.breakSchema();await assert.rejects(repo.loadIdentity(10),e=>e.status===503);
});
test('copy harness refuses missing opt-in, unmarked/wrong targets and the known live laptop',async()=>{
 const {assertDisposableCopy,CONFIRM}=require('../scripts/sql-copy-support');
 const saved={approval:process.env.PHASE7_SQL_COPY_TESTS,server:process.env.PHASE7_COPY_SERVER};
 try{
  delete process.env.PHASE7_SQL_COPY_TESTS;delete process.env.PHASE7_COPY_SERVER;
  await assert.rejects(assertDisposableCopy({request(){assert.fail('No connection query without opt-in');}}),/opt-in/);
  process.env.PHASE7_SQL_COPY_TESTS=CONFIRM;
  for(const c of [
   {server_name:'COPYHOST\\TEST',database_name:'TIMETOCREDITDB',copy_marker:null},
   {server_name:'WRONGHOST\\TEST',database_name:'TIMETOCREDITDB',copy_marker:'phase7-milestone-1-disposable'},
   {server_name:'COPYHOST\\TEST',database_name:'OtherDB',copy_marker:'phase7-milestone-1-disposable'},
   {server_name:'LAPTOP-PK6NTIG6\\SQLEXPRESS',database_name:'TIMETOCREDITDB',copy_marker:'phase7-milestone-1-disposable'},
   {server_name:'SAVAGEZA\\SQLEXPRESS',database_name:'TIMETOCREDITDB',copy_marker:'phase7-milestone-1-disposable'},
  ]){
   process.env.PHASE7_COPY_SERVER=(c.server_name.startsWith('LAPTOP')||c.server_name.startsWith('SAVAGEZA'))?c.server_name:'COPYHOST\\TEST';
   await assert.rejects(assertDisposableCopy({request:()=>({query:async()=>({recordset:[c]})})}),/verification failed/);
  }
 }finally{
  if(saved.approval===undefined)delete process.env.PHASE7_SQL_COPY_TESTS;else process.env.PHASE7_SQL_COPY_TESTS=saved.approval;
  if(saved.server===undefined)delete process.env.PHASE7_COPY_SERVER;else process.env.PHASE7_COPY_SERVER=saved.server;
 }
});
