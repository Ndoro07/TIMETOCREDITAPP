const {test}=require('node:test'),assert=require('node:assert/strict');
const {stageRecordsets}=require('../fixtures/schema-stages');
const {INTENT,MARKER,IDENTITY_SQL,LIVE,verifyIntent,preflight,main}=require('../scripts/preflight-writer-copy');
const {SCHEMA_QUERY}=require('../backend/database/schema');

function intent(changes={}) {
  return {PHASE7_READONLY_COPY_PREFLIGHT:INTENT,
    DB_SERVER:'TEST-SQL-COPY',DB_INSTANCE:'SQLEXPRESSCOPY',
    DB_NAME:'TIMETOCREDITDB',PHASE7_COPY_SERVER:'TEST-SQL-COPY\\SQLEXPRESSCOPY',...changes};
}
function fake({identity={},recordsets=stageRecordsets('desktop-participants-v1')}={}) {
  const calls=[];
  const connect=async work=>work({request:()=>({query:async sql=>{
    calls.push(sql);
    if(sql===IDENTITY_SQL)return {recordset:[{server_name:'TEST-SQL-COPY\\SQLEXPRESSCOPY',database_name:'TIMETOCREDITDB',copy_marker:MARKER,...identity}]};
    if(sql===SCHEMA_QUERY)return {recordsets};
    throw Error('Unexpected SQL statement');
  }})});
  return {connect,calls};
}
test('read-only preflight refuses missing opt-in and malformed arguments before connection',async()=>{
  let connects=0;const connect=async()=>{connects++;throw Error('Unexpected connection');};
  for(const env of [intent({PHASE7_READONLY_COPY_PREFLIGHT:undefined}),intent({DB_SERVER:''}),
    intent({PHASE7_COPY_SERVER:'OTHER\\SQLEXPRESSCOPY'}),intent({DB_NAME:'other'}),
    intent({DB_SERVER:'localhost',PHASE7_COPY_SERVER:'localhost\\SQLEXPRESSCOPY'}),
    intent({DB_INSTANCE:'SQLEXPRESS COPY',PHASE7_COPY_SERVER:'TEST-SQL-COPY\\SQLEXPRESS COPY'})])
    await assert.rejects(preflight({env,connect}));
  await assert.rejects(main([],{env:intent(),connect}),/Usage/);
  assert.equal(connects,0);
});
test('preflight refuses both known live SQL Server targets before even connecting',async()=>{
  for(const name of LIVE){
    const [host,instance]=name.split('\\');let opened=false;
    await assert.rejects(preflight({env:intent({DB_SERVER:host,DB_INSTANCE:instance,PHASE7_COPY_SERVER:name}),connect:async()=>{opened=true;}}));
    assert.equal(opened,false);
  }
});
test('read-only target check requires exact SQL Server identity, marker, and expected database',async()=>{
  for(const identity of [{server_name:'SAVAGEZA\\SQLEXPRESS'},
    {server_name:'TEST-SQL-COPY\\WRONG'},{database_name:'tempdb'},{copy_marker:null},{copy_marker:'old-marker'}]){
    const f=fake({identity});
    await assert.rejects(preflight({connect:f.connect,env:intent()}));
    assert.deepEqual(f.calls,[IDENTITY_SQL]); // No metadata or row reads after wrong identity.
  }
});
test('read-only metadata preflight accepts only the reviewed participant structure',async()=>{
  const allowed=fake(),result=await preflight({connect:allowed.connect,env:intent()});
  assert.deepEqual(result,{disposableCopyVerified:true,schemaStage:'desktop-participants-v1',metadataOnly:true,
    sessionWritesEnabled:false,migrationAuthorized:false});
  assert(Object.isFrozen(result));assert.deepEqual(allowed.calls,[IDENTITY_SQL,SCHEMA_QUERY]);
  for(const sql of allowed.calls) {
    assert.match(sql,/^SELECT/i.test(sql.trim())?/SELECT/i:/SELECT/i);
    assert.doesNotMatch(sql,/\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|MERGE|TRUNCATE|EXEC|COMMIT|ROLLBACK)\b/i);
    assert.doesNotMatch(sql,/\bFROM\s+dbo\.(Persons|Library_users|Service_requests|Transactions|Online_sessions)\b/i);
  }
});
test('unreviewed schema, incomplete metadata and mismatched collation refuse rehearsal',async()=>{
  const changes=[
    stageRecordsets('desktop-bridge-v1'),
    stageRecordsets('desktop-participants-v1'),
    stageRecordsets('desktop-participants-v1'),
    stageRecordsets('desktop-participants-v1'),
  ];
  changes[1][0].pop();changes[2][5][0].can_view_definition=0;
  changes[3][5][0].database_collation='UNREVIEWED_COLLATION';
  for(const recordsets of changes){
    const f=fake({recordsets});
    await assert.rejects(preflight({connect:f.connect,env:intent()}));
    assert.deepEqual(f.calls,[IDENTITY_SQL,SCHEMA_QUERY]);
  }
});
test('preflight opt-in does not alter Phase 7 session and credit gates',()=>{
  const flags=require('../backend/config/phase7'),approval=require('../backend/config/session-writer-approval');
  assert.equal(flags.sessions,false);assert.equal(flags.attendance,false);assert.equal(flags.creditPosting,false);
  assert.equal(approval.approved,false);assert.equal(approval.definitionSha256,null);
  assert.equal(verifyIntent(intent()),'test-sql-copy\\sqlexpresscopy');
});
