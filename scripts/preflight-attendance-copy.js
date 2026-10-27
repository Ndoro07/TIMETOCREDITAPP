'use strict';
// Read-only Phase 8 test-copy gate. NEVER migrates, marks attendance, or settles
// any credits. Deliberately separate from the application startup path.
const {withConnection}=require('../backend/database/connection');
const {SCHEMA_QUERY}=require('../backend/database/schema');
const {verifyAttendanceStage}=require('../backend/database/stages');
const {resolveStatus}=require('../backend/auth/statuses');

const EXPECTED_SERVER='SAVAGEZA\\P7COPY';
const EXPECTED_DATABASE='TIMETOCREDITDB';
const MARKER='desktop-session-writer-disposable-v1';
const INTENT='I_APPROVE_READ_ONLY_ATTENDANCE_COPY_PREFLIGHT';
const IDENTITY_SQL=[
  "SELECT CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) AS server_name,",
  'DB_NAME() AS database_name,',
  "(SELECT CONVERT(nvarchar(128),value) FROM sys.extended_properties WHERE class=0 AND name=N'TIMETOCREDITAPP_DISPOSABLE_COPY') AS copy_marker;",
].join('\n');
const TYPES_SQL='SELECT ttid,type_name FROM dbo.Transaction_types;';
const STATUSES_SQL='SELECT status_id,status_name FROM dbo.Statuses;';
const COUNTS_SQL=[
 'SELECT',
 '(SELECT COUNT_BIG(*) FROM dbo.Session_attendance) AS attendance_rows,',
 '(SELECT COUNT_BIG(*) FROM dbo.Session_credit_settlements) AS settlement_rows,',
 '(SELECT COUNT_BIG(*) FROM dbo.Online_sessions WHERE status_id=6) AS completed_sessions;',
].join('\n');

function verifyConfiguration(env=process.env){
  if(env.PHASE8_READONLY_COPY_PREFLIGHT!==INTENT)
    throw Error('Explicit read-only attendance copy preflight intent is required.');
  if(env.DB_SERVER!=='SAVAGEZA'||env.DB_INSTANCE!=='P7COPY'||
     env.DB_NAME!==EXPECTED_DATABASE)
    throw Error('Phase 8 verification is restricted to SAVAGEZA\\P7COPY / TIMETOCREDITDB.');
  return EXPECTED_SERVER;
}
function verifyTypes(rows){
  if(!Array.isArray(rows)||rows.filter(r=>r.ttid===1&&typeof r.type_name==='string'&&r.type_name.trim().toLowerCase()==='earned').length!==1||
    rows.filter(r=>r.ttid===2&&typeof r.type_name==='string'&&r.type_name.trim().toLowerCase()==='spent').length!==1||
    rows.filter(r=>[1,2].includes(r.ttid)||typeof r.type_name==='string'&&['earned','spent'].includes(r.type_name.trim().toLowerCase())).length!==2)
    throw Error('Transaction types Earned=1 and Spent=2 are missing or ambiguous on the disposable copy.');
  return true;
}
async function preflight({env=process.env,connect=withConnection,verifySchema=verifyAttendanceStage}={}){
  verifyConfiguration(env);
  return connect(async pool=>{
    const identity=(await pool.request().query(IDENTITY_SQL)).recordset?.[0];
    if(!identity||identity.server_name?.toUpperCase()!==EXPECTED_SERVER.toUpperCase()||
      identity.database_name!==EXPECTED_DATABASE||identity.copy_marker!==MARKER)
      throw Error('Wrong server, database or disposable marker; attendance preflight denied.');
    const schema=await pool.request().query(SCHEMA_QUERY);
    if(verifySchema(schema.recordsets)!=='desktop-attendance-v1')
      throw Error('Expected exact Phase 8 attendance schema not recognized.');
    verifyTypes((await pool.request().query(TYPES_SQL)).recordset);
    const statuses=(await pool.request().query(STATUSES_SQL)).recordset;
    resolveStatus(statuses,'completed');
    resolveStatus(statuses,'processed');
    const counts=(await pool.request().query(COUNTS_SQL)).recordset?.[0];
    if(!counts||['attendance_rows','settlement_rows','completed_sessions'].some(k=>
       !Number.isSafeInteger(counts[k])||counts[k]<0))
      throw Error('Phase 8 read-only row counts could not be verified.');
    return Object.freeze({
      disposableCopyVerified:true,
      schemaStage:'desktop-attendance-v1',
      transactionTypesVerified:true,
      statusesVerified:true,
      attendanceRows:counts.attendance_rows,
      settlementRows:counts.settlement_rows,
      completedSessions:counts.completed_sessions,
      writesPerformed:false,
      settlementEnabled:false
    });
  });
}
async function main(args=process.argv.slice(2),options={}){
  if(args.length!==1||args[0]!=='--read-only')
    throw Error('Usage: npm run preflight:attendance-copy -- --read-only');
  const data=await preflight(options);
  console.log('Verified disposable test instance, exact Phase 8 schema, transaction types, and session statuses.');
  console.log('Attendance records: '+data.attendanceRows+'; settlements: '+data.settlementRows+'; Completed sessions: '+data.completedSessions+'.');
  console.log('READ ONLY PASS: No attendance, transaction, or credit-balance changes were made.');
}
if(require.main===module)main().catch(()=>{
  console.error('Read-only Phase 8 preflight refused. Confirm the test instance, marker, two tables, reviewed metadata, and status/transaction types. No writes were attempted.');
  process.exitCode=1;
});
module.exports={EXPECTED_SERVER,EXPECTED_DATABASE,MARKER,INTENT,
  IDENTITY_SQL,TYPES_SQL,STATUSES_SQL,COUNTS_SQL,
  verifyConfiguration,verifyTypes,preflight,main};
