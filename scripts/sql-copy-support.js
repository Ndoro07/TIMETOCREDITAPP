// Explicit opt-in restored-copy testing only. No invocation from app/start/setup/test hooks.
const fs=require('node:fs');
const path=require('node:path');
const {SCHEMA_QUERY}=require('../backend/database/schema');
const {detectStage}=require('../backend/database/stages');
const baseline=require('../backend/database/contracts/baseline-v1.json');
const CONFIRM='I_APPROVE_DISPOSABLE_COPY_TESTS';
async function assertDisposableCopy(pool){
 if(process.env.PHASE7_SQL_COPY_TESTS!==CONFIRM || !process.env.PHASE7_COPY_SERVER)throw new Error('Explicit disposable-copy opt-in and expected server required.');
 const r=await pool.request().query(`SELECT CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) AS server_name, DB_NAME() AS database_name,
 (SELECT CONVERT(nvarchar(128),value) FROM sys.extended_properties WHERE class=0 AND name=N'TIMETOCREDITAPP_DISPOSABLE_COPY') AS copy_marker;`);
 const c=r.recordset[0];
 if(c.database_name!=='TIMETOCREDITDB' || c.server_name.toLowerCase()!==process.env.PHASE7_COPY_SERVER.toLowerCase() || ['laptop-pk6ntig6\\sqlexpress','savageza\\sqlexpress'].includes(c.server_name.toLowerCase()) || c.copy_marker!=='phase7-milestone-1-disposable')throw new Error('Disposable-copy target verification failed; no migration executed.');
}
async function beginRehearsal(pool,sql){
 await assertDisposableCopy(pool);
 const tx=new sql.Transaction(pool);await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
 try{
  const request=new sql.Request(tx);
  await request.query(`DECLARE @result int; EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;
    IF @result<0 THROW 51000,'Migration lock unavailable.',1;
    EXEC sys.sp_set_session_context @key=N'P7_MIGRATION_APPROVAL',@value=N'session-mvp-v1-reviewed';`);
  return tx;
 }catch(error){await tx.rollback();throw error;}
}
async function stageInTransaction(tx,sql){return detectStage((await new sql.Request(tx).query(SCHEMA_QUERY)).recordsets);}
async function applyArtifact(tx,sql,name){
 const expected=name==='001-up.sql'?['baseline-v1','session-mvp-v1']:name==='001-down-empty-only.sql'?['session-mvp-v1','baseline-v1']:null;
 if(!expected || await stageInTransaction(tx,sql)!==expected[0])throw new Error('Wrong migration or schema stage.');
 await new sql.Request(tx).batch(fs.readFileSync(path.join(__dirname,'../migrations/phase7-session-mvp',name),'utf8'));
 if(await stageInTransaction(tx,sql)!==expected[1])throw new Error('Post-migration contract mismatch: rollback required.');
}
async function originalFingerprints(tx,sql){
 // Hash on SQL Server; no application records/password values leave the restored server.
 const tables=[...new Set(baseline.columns.map(c=>c.table_name))],result={};
 for(const table of tables){
  const columns=baseline.columns.filter(c=>c.table_name===table).map(c=>'['+c.column_name+']').join(',');
  const pk=baseline.indexes.find(i=>i.table_name===table&&i.is_primary_key).column_name;
  const r=await new sql.Request(tx).query(`SELECT COUNT_BIG(*) AS row_count, HASHBYTES('SHA2_256',CONVERT(nvarchar(max),(SELECT ${columns} FROM [dbo].[${table}] ORDER BY [${pk}] FOR JSON PATH,INCLUDE_NULL_VALUES))) AS digest FROM [dbo].[${table}];`);
  result[table]={count:String(r.recordset[0].row_count),digest:r.recordset[0].digest.toString('hex')};
 }
 return result;
}
module.exports={CONFIRM,assertDisposableCopy,beginRehearsal,stageInTransaction,applyArtifact,originalFingerprints};
