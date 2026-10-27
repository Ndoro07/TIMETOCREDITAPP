// READ ONLY. Checks a separately marked disposable SQL Server instance.
// Never imported by application startup; never executes DDL, DML or a session writer.
const {withConnection}=require('../backend/database/connection');
const {SCHEMA_QUERY}=require('../backend/database/schema');
const {detectStage}=require('../backend/database/stages');
const INTENT='I_APPROVE_READ_ONLY_DISPOSABLE_COPY_PREFLIGHT';
const MARKER='desktop-session-writer-disposable-v1';
const SOURCE_STAGE='desktop-participants-v1';
const LIVE=new Set(['savageza\\sqlexpress','laptop-pk6ntig6\\sqlexpress']);
const IDENTITY_SQL=`SELECT CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) AS server_name,
 DB_NAME() AS database_name,
 (SELECT CONVERT(nvarchar(128),value) FROM sys.extended_properties
  WHERE class=0 AND name=N'TIMETOCREDITAPP_DISPOSABLE_COPY') AS copy_marker;`;

function verifyIntent(env=process.env) {
  if(env.PHASE7_READONLY_COPY_PREFLIGHT!==INTENT)
    throw Error('Read-only copy preflight requires separate explicit opt-in.');
  const names=['DB_SERVER','DB_INSTANCE','DB_NAME','PHASE7_COPY_SERVER'];
  if(names.some(name=>typeof env[name]!=='string'||!env[name].trim()||env[name]!==env[name].trim()))
    throw Error('A named, independently configured disposable SQL Server is required.');
  const configured=`${env.DB_SERVER}\\${env.DB_INSTANCE}`.toLowerCase();
  const expected=env.PHASE7_COPY_SERVER.toLowerCase();
  if(env.DB_NAME!=='TIMETOCREDITDB'||configured!==expected||LIVE.has(configured)
    ||['localhost','.','127.0.0.1','(local)'].includes(env.DB_SERVER.toLowerCase())
    ||! /^[a-z0-9_.-]+$/i.test(env.DB_SERVER)||! /^[a-z0-9_-]+$/i.test(env.DB_INSTANCE))
    throw Error('Only an explicitly named, isolated and non-live restored instance is permitted.');
  return expected;
}
async function preflight({connect=withConnection,env=process.env}={}) {
  // Refuse invalid intent or known live targets BEFORE opening a connection.
  const expected=verifyIntent(env);
  return connect(async(pool)=>{
    const identity=await pool.request().query(IDENTITY_SQL);
    const row=identity.recordset?.[0];
    if(!row||typeof row.server_name!=='string'||row.server_name.toLowerCase()!==expected
      ||LIVE.has(row.server_name.toLowerCase())||row.database_name!=='TIMETOCREDITDB'
      ||row.copy_marker!==MARKER)
      throw Error('The target is not a separately marked disposable SQL Server copy.');
    const metadata=await pool.request().query(SCHEMA_QUERY);
    if(detectStage(metadata.recordsets)!==SOURCE_STAGE)
      throw Error('The disposable copy does not have the exactly reviewed participant schema.');
    return Object.freeze({
      disposableCopyVerified:true,
      schemaStage:SOURCE_STAGE,
      metadataOnly:true,
      sessionWritesEnabled:false,
      migrationAuthorized:false,
    });
  });
}
async function main(args=process.argv.slice(2),options={}) {
  if(args.length!==1||args[0]!=='--read-only')
    throw Error('Usage: npm run preflight:writer-copy -- --read-only');
  const result=await preflight(options);
  console.log('Isolated copy marker, server identity and exact reviewed schema verified.');
  console.log('Read-only preflight passed. No records were selected or changed; no migration or session creation was authorized.');
  console.log('Schema stage: '+result.schemaStage+'. Session writes remain disabled.');
}
if(require.main===module)main().catch(()=>{
  // Never echo ODBC connection strings, .env settings, server responses or raw metadata.
  console.error('Read-only copy preflight refused. Check the isolated instance name, explicit opt-in, disposable marker and exact reviewed metadata. No SQL writes were attempted.');
  process.exitCode=1;
});
module.exports={INTENT,MARKER,SOURCE_STAGE,IDENTITY_SQL,LIVE,verifyIntent,preflight,main};
