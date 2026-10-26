// Native REHEARSAL adapter only. No production import and no execution on module load.
const {withConnection}=require('../backend/database/connection');
const {SCHEMA_QUERY}=require('../backend/database/schema');
const {detectStage,fromRecordsets}=require('../backend/database/stages');
const {expressionHash}=require('../backend/database/sql-expression');
const {contract}=require('../backend/sessions/proposed-contract');
const {scheduleInTransaction}=require('../backend/sessions/proposed-writer');
const {AccessError}=require('../backend/auth/authorization');
const CONFIRM='I_APPROVE_DESKTOP_WRITER_DISPOSABLE_COPY_TESTS';
function assertCandidate(recordsets){
 const definitions=report=>({...report,
  indexes:report.indexes.map(({filter_definition,...row})=>({...row,filter_hash:row.has_filter?expressionHash(filter_definition):null})),
  checks:report.checks.map(({definition,...row})=>({...row,definition_hash:expressionHash(definition,{temporalProposal:true})})),
 });
 const actual=definitions(fromRecordsets(recordsets)),expected=definitions(contract);
 if(actual.context?.database_name!==contract.database||actual.context.can_view_definition!==1)throw Error('Incomplete metadata');
 for(const key of ['columns','indexes','foreignKeys','checks','triggers']){
  const remaining=[...actual[key]];
  for(const row of expected[key]){const i=remaining.findIndex(a=>Object.keys(row).every(k=>a[k]===row[k]));if(i<0)throw Error('Proposed target contract mismatch: '+key);remaining.splice(i,1);}
  if(remaining.length)throw Error('Unexpected target metadata: '+key);
 }
}
async function assertCopy(pool){
 if(process.env.PHASE7_WRITER_COPY_TESTS!==CONFIRM||!process.env.PHASE7_COPY_SERVER)throw Error('Explicit restored-copy opt-in and expected server required');
 const {recordset:[row]}=await pool.request().query(`SELECT CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) AS server_name,DB_NAME() AS database_name,
 (SELECT CONVERT(nvarchar(128),value) FROM sys.extended_properties WHERE class=0 AND name=N'TIMETOCREDITAPP_DISPOSABLE_COPY') AS copy_marker;`);
 if(!row||typeof row.server_name!=='string'||row.server_name.toLowerCase()!==process.env.PHASE7_COPY_SERVER.toLowerCase()||['savageza\\sqlexpress','laptop-pk6ntig6\\sqlexpress'].includes(row.server_name.toLowerCase())||row.database_name!=='TIMETOCREDITDB'||row.copy_marker!=='desktop-session-writer-disposable-v1')throw Error('Disposable-copy target verification failed');
}
async function inCopyTransaction(work,{connect=withConnection,expected='candidate',commit=false}={}){
 return connect(async(pool,sql)=>{
  await assertCopy(pool);
  const transaction=new sql.Transaction(pool);let ended=false;
  transaction.on('rollback',()=>{ended=true;});
  await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
  const tx={query:async(text,parameters={})=>{
   const request=new sql.Request(transaction);
   for(const [name,value]of Object.entries(parameters))request.input(name,typeof value==='number'?sql.Int:sql.NVarChar(sql.MAX),value);
   return (await request.query(text)).recordsets;
  }};
  try{
   const [locks]=await tx.query(`DECLARE @result int;EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;SELECT @result AS result;`);
   if(locks[0].result<0)throw new AccessError('Scheduling is busy; retry with the same operation key.',409);
   const metadata=await tx.query(SCHEMA_QUERY);
   if(expected==='candidate')assertCandidate(metadata);
   else if(expected==='source'){if(detectStage(metadata)!=='desktop-bridge-v1')throw Error('Desktop source contract required');}
   else throw Error('Unknown rehearsal stage');
   const result=await work(tx,sql,transaction);
   if(commit){if(ended)throw Error('Transaction was rolled back before commit');await transaction.commit();}
   else if(!ended)await transaction.rollback();
   ended=true;
   return result;
  }catch(error){
   if(!ended)await transaction.rollback().catch(()=>{});
   if([547,2601,2627,1205,1222].includes(error.number))throw new AccessError('Scheduling conflict; retry with the same operation key. Nothing was saved.',409);
   throw error;
  }
 });
}
const rehearseSchedule=(context,body,key,options)=>inCopyTransaction(tx=>scheduleInTransaction(tx,context,body,key),options);
module.exports={CONFIRM,assertCopy,assertCandidate,inCopyTransaction,rehearseSchedule};
