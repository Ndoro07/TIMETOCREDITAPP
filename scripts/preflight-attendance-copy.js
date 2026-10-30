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
 '(SELECT COUNT(*) FROM dbo.Session_attendance) AS attendance_rows,',
 '(SELECT COUNT(*) FROM dbo.Session_credit_settlements) AS settlement_rows,',
 '(SELECT COUNT(*) FROM dbo.Online_sessions WHERE status_id=6) AS completed_sessions;',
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
// Only phase labels are printed on failure. Never expose SQL Server
// connection strings, credentials, raw schema, or query error details.
const PHASE_HINTS=Object.freeze({
  CONFIGURATION:'Verify the PowerShell DB_SERVER, DB_INSTANCE, DB_NAME, and read-only intent values.',
  CONNECTION:'Verify the local ODBC driver, Windows login access, and that P7COPY is running.',
  COPY_IDENTITY:'Verify P7COPY server name, TIMETOCREDITDB and the disposable-copy marker.',
  SCHEMA_QUERY:'Confirm database metadata visibility (VIEW DEFINITION) and SQL access.',
  SCHEMA_EXACT_MATCH:'The database schema differs from the reviewed Phase 8 contract; inspect metadata before any writes.',
  TRANSACTION_TYPES_QUERY:'Check that Transaction_types is readable.',
  TRANSACTION_TYPES_MATCH:'Check Earned (ttid=1) and Spent (ttid=2), with no duplicates.',
  SESSION_STATUSES_QUERY:'Check that Statuses is readable.',
  SESSION_STATUSES_MATCH:'Check Completed (status_id=6) and Credits Processed (status_id=8) labels.',
  ROW_COUNTS_QUERY:'Check that the attendance, settlement, and online session tables can be read.',
  ROW_COUNTS_MATCH:'Read-only row counts were missing or invalid.',
});
async function preflight({env=process.env,connect=withConnection,verifySchema=verifyAttendanceStage}={}){
  let phase='CONFIGURATION';
  try{
    verifyConfiguration(env);
    phase='CONNECTION';
    return await connect(async pool=>{
      phase='COPY_IDENTITY';
      const identity=(await pool.request().query(IDENTITY_SQL)).recordset?.[0];
      if(!identity||identity.server_name?.toUpperCase()!==EXPECTED_SERVER.toUpperCase()||
        identity.database_name!==EXPECTED_DATABASE||identity.copy_marker!==MARKER)
        throw Error('Wrong server, database or disposable marker; attendance preflight denied.');
      phase='SCHEMA_QUERY';
      const schema=await pool.request().query(SCHEMA_QUERY);
      phase='SCHEMA_EXACT_MATCH';
      if(verifySchema(schema.recordsets)!=='desktop-attendance-v1')
        throw Error('Expected exact Phase 8 attendance schema not recognized.');
      phase='TRANSACTION_TYPES_QUERY';
      const types=(await pool.request().query(TYPES_SQL)).recordset;
      phase='TRANSACTION_TYPES_MATCH';
      verifyTypes(types);
      phase='SESSION_STATUSES_QUERY';
      const statuses=(await pool.request().query(STATUSES_SQL)).recordset;
      phase='SESSION_STATUSES_MATCH';
      resolveStatus(statuses,'completed');
      resolveStatus(statuses,'processed');
      phase='ROW_COUNTS_QUERY';
      const counts=(await pool.request().query(COUNTS_SQL)).recordset?.[0];
      phase='ROW_COUNTS_MATCH';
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
  }catch(error){
    // A fixed allowlisted phase is enough to diagnose the failing check.
    // Do not echo native SQL/ODBC errors, SQL statements, or credentials.
    const failure=new Error('Read-only attendance preflight refused.');
    failure.phase=Object.hasOwn(PHASE_HINTS,phase)?phase:'CONNECTION';
    throw failure;
  }
}
async function main(args=process.argv.slice(2),options={}){
  if(args.length!==1||args[0]!=='--read-only')
    throw Error('Usage: npm run preflight:attendance-copy -- --read-only');
  const data=await preflight(options);
  console.log('Verified disposable test instance, exact Phase 8 schema, transaction types, and session statuses.');
  console.log('Attendance records: '+data.attendanceRows+'; settlements: '+data.settlementRows+'; Completed sessions: '+data.completedSessions+'.');
  console.log('READ ONLY PASS: No attendance, transaction, or credit-balance changes were made.');
}

if(require.main===module)main().catch(error=>{
  const stage=Object.hasOwn(PHASE_HINTS,error?.phase)?error.phase:'CONFIGURATION';
  console.error('READ-ONLY PREFLIGHT STOPPED AT: '+stage);
  console.error(PHASE_HINTS[stage]);
  console.error('No database writes were attempted. Leave SESSION_ACCOUNTING_MODE disabled.');
  process.exitCode=1;
});
module.exports={EXPECTED_SERVER,EXPECTED_DATABASE,MARKER,INTENT,
  IDENTITY_SQL,TYPES_SQL,STATUSES_SQL,COUNTS_SQL,
  verifyConfiguration,verifyTypes,preflight,main};
