'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {
  EXPECTED_SERVER,EXPECTED_DATABASE,MARKER,INTENT,
  IDENTITY_SQL,TYPES_SQL,STATUSES_SQL,COUNTS_SQL,
  verifyConfiguration,verifyTypes,preflight,
}=require('../scripts/preflight-attendance-copy');
const {SCHEMA_QUERY}=require('../backend/database/schema');

const safeEnv=()=>({
  DB_SERVER:'SAVAGEZA',DB_INSTANCE:'P7COPY',DB_NAME:'TIMETOCREDITDB',
  PHASE8_READONLY_COPY_PREFLIGHT:INTENT,
});
const goodIdentity=()=>({server_name:EXPECTED_SERVER,database_name:EXPECTED_DATABASE,copy_marker:MARKER});
function fakeConnection({identity=goodIdentity(),schemaStage='desktop-attendance-v1',
  types=[{ttid:1,type_name:'Earned'},{ttid:2,type_name:'Spent'}],
  statuses=[{status_id:6,status_name:'Online Session Completed'},{status_id:8,status_name:'Credits Processed'}],
  counts={attendance_rows:0,settlement_rows:0,completed_sessions:1},
}={}){
  const statements=[];
  const connect=async work=>work({
    request:()=>({query:async statement=>{
      statements.push(statement);
      if(statement===IDENTITY_SQL)return {recordset:[identity]};
      if(statement===SCHEMA_QUERY)return {recordsets:[['metadata']]};
      if(statement===TYPES_SQL)return {recordset:types};
      if(statement===STATUSES_SQL)return {recordset:statuses};
      if(statement===COUNTS_SQL)return {recordset:[counts]};
      throw Error('Unreviewed SQL statement encountered in read-only verification.');
    }}),
  });
  return {statements,connect,verifySchema:()=>schemaStage};
}
test('refuses absent intent and wrong instance before making any SQL connection',async()=>{
  let connections=0;
  for(const env of [
    {...safeEnv(),PHASE8_READONLY_COPY_PREFLIGHT:undefined},
    {...safeEnv(),DB_INSTANCE:'SQLEXPRESS'},
    {...safeEnv(),DB_SERVER:'localhost'},
    {...safeEnv(),DB_NAME:'master'},
  ]){
    assert.throws(()=>verifyConfiguration(env));
    await assert.rejects(preflight({env,connect:async()=>{connections++;}}),{phase:'CONFIGURATION'});
  }
  assert.equal(connections,0);
});
test('correct copy, marker, schema, types and statuses pass read-only verification',async()=>{
  const fixture=fakeConnection();
  const result=await preflight({env:safeEnv(),...fixture});
  assert.equal(result.disposableCopyVerified,true);
  assert.equal(result.schemaStage,'desktop-attendance-v1');
  assert.equal(result.transactionTypesVerified,true);
  assert.equal(result.statusesVerified,true);
  assert.equal(result.attendanceRows,0);
  assert.equal(result.settlementRows,0);
  assert.equal(result.completedSessions,1);
  assert.equal(result.writesPerformed,false);
  assert.equal(result.settlementEnabled,false);
  assert.deepEqual(fixture.statements,[IDENTITY_SQL,SCHEMA_QUERY,TYPES_SQL,STATUSES_SQL,COUNTS_SQL]);
  assert(fixture.statements.every(sql=>/^\s*SELECT\b/i.test(sql)));
});
test('wrong real database server or disposable marker refuses before schema read',async()=>{
  for(const identity of [
    {...goodIdentity(),server_name:'SAVAGEZA\\SQLEXPRESS'},
    {...goodIdentity(),copy_marker:null},
    {...goodIdentity(),database_name:'master'},
  ]){
    const fixture=fakeConnection({identity});
    await assert.rejects(preflight({env:safeEnv(),...fixture}),{phase:'COPY_IDENTITY'});
    assert.deepEqual(fixture.statements,[IDENTITY_SQL]);
  }
});
test('legacy database schema fails closed even when two tables may exist',async()=>{
  const fixture=fakeConnection({schemaStage:'desktop-participants-v1'});
  await assert.rejects(preflight({env:safeEnv(),...fixture}),{phase:'SCHEMA_EXACT_MATCH'});
  assert.deepEqual(fixture.statements,[IDENTITY_SQL,SCHEMA_QUERY]);
});
test('ambiguous/missing Earned and Spent IDs fail closed',async()=>{
  for(const rows of [
    [],
    [{ttid:1,type_name:'Earned'}],
    [{ttid:1,type_name:'Spent'},{ttid:2,type_name:'Earned'}],
    [{ttid:1,type_name:'Earned'},{ttid:2,type_name:'Spent'},{ttid:3,type_name:'Earned'}],
  ]){
    assert.throws(()=>verifyTypes(rows));
    const fixture=fakeConnection({types:rows});
    await assert.rejects(preflight({env:safeEnv(),...fixture}),{phase:'TRANSACTION_TYPES_MATCH'});
    assert.deepEqual(fixture.statements,[IDENTITY_SQL,SCHEMA_QUERY,TYPES_SQL]);
  }
});
test('missing required completion or credits-processed workflow status fails',async()=>{
  for(const statuses of [
    [{status_id:6,status_name:'Completed'}],
    [{status_id:6,status_name:'Online Session Completed'},{status_id:8,status_name:'Wrong Label'}],
  ]){
    const fixture=fakeConnection({statuses});
    await assert.rejects(preflight({env:safeEnv(),...fixture}),{phase:'SESSION_STATUSES_MATCH'});
    assert.deepEqual(fixture.statements,[IDENTITY_SQL,SCHEMA_QUERY,TYPES_SQL,STATUSES_SQL]);
  }
});
test('unusable row counts cause read-only preflight to refuse',async()=>{
  const fixture=fakeConnection({counts:{attendance_rows:-1,settlement_rows:0,completed_sessions:1}});
  await assert.rejects(preflight({env:safeEnv(),...fixture}));
});
