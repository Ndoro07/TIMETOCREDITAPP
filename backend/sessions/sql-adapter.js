const fs=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const {withConnection}=require('../database/connection');
const {SCHEMA_QUERY}=require('../database/schema');
const {AccessError,validId}=require('../auth/authorization');
const {assertCandidate}=require('./schema-contract');
const {schedulePlan}=require('./validation');
const {resolveStatus}=require('../auth/statuses');
const phase7=require('../config/phase7'),approval=require('../config/session-writer-approval');
const PROCEDURE='dbo.Create_group_online_session';
const normalize=text=>text.replace(/\r\n/g,'\n').trim();
const definitionHash=text=>createHash('sha256').update(normalize(text),'utf8').digest('hex');
const candidateDefinition=()=>fs.readFileSync(path.join(__dirname,'../database/proposals/create-group-online-session.sql'),'utf8');
const SECURE_BOUNDARY_QUERY=`SELECT OBJECT_DEFINITION(OBJECT_ID(N'dbo.Create_group_online_session',N'P')) AS definition,
 HAS_PERMS_BY_NAME(N'dbo.Create_group_online_session',N'OBJECT',N'EXECUTE') AS can_execute,
 IS_MEMBER(N'db_owner') AS is_owner,IS_SRVROLEMEMBER(N'sysadmin') AS is_sysadmin,
 HAS_PERMS_BY_NAME(DB_NAME(),N'DATABASE',N'CONTROL') AS database_control,
 HAS_PERMS_BY_NAME(N'dbo',N'SCHEMA',N'ALTER') AS schema_alter,
 HAS_PERMS_BY_NAME(N'dbo.Create_group_online_session',N'OBJECT',N'ALTER') AS procedure_alter,
 HAS_PERMS_BY_NAME(N'dbo.Create_group_online_session',N'OBJECT',N'CONTROL') AS procedure_control,
 HAS_PERMS_BY_NAME(DB_NAME(),N'DATABASE',N'IMPERSONATE ANY USER') AS database_impersonate,
 HAS_PERMS_BY_NAME(N'dbo',N'USER',N'IMPERSONATE') AS dbo_impersonate;
 SELECT p.name,t.name AS type_name,p.max_length,p.is_output FROM sys.parameters p JOIN sys.types t ON t.user_type_id=p.user_type_id WHERE p.object_id=OBJECT_ID(N'dbo.Create_group_online_session',N'P') ORDER BY p.parameter_id;
 SELECT t.name AS table_name,HAS_PERMS_BY_NAME(N'dbo.'+t.name,N'OBJECT',N'INSERT') AS can_insert,
 HAS_PERMS_BY_NAME(N'dbo.'+t.name,N'OBJECT',N'UPDATE') AS can_update,HAS_PERMS_BY_NAME(N'dbo.'+t.name,N'OBJECT',N'DELETE') AS can_delete
 FROM sys.tables t WHERE SCHEMA_NAME(t.schema_id)=N'dbo' AND t.name IN (N'Online_sessions',N'Session_participants',N'Session_schedules',N'Session_request_bindings');`;
function assertBoundary(sets,approved){
 const [modules,parameters,permissions]=sets,object=modules?.[0];
 if(modules?.length!==1||typeof object.definition!=='string'||object.can_execute!==1||object.is_owner!==0||object.is_sysadmin!==0
  ||['database_control','schema_alter','procedure_alter','procedure_control','database_impersonate','dbo_impersonate'].some(k=>object[k]!==0)
  ||definitionHash(object.definition)!==approved.definitionSha256||approved.definitionSha256!==definitionHash(candidateDefinition()))throw new AccessError('The approved execute-only scheduling boundary is unavailable.',503);
 const expected=[['@person_id','int',4],['@operation_key','uniqueidentifier',16],['@payload','nvarchar',-1]];
 if(parameters?.length!==expected.length||expected.some((e,i)=>parameters[i].name!==e[0]||parameters[i].type_name!==e[1]||parameters[i].max_length!==e[2]||parameters[i].is_output!==false))throw new AccessError('Scheduling parameters require security review.',503);
 const tables=['Online_sessions','Session_participants','Session_schedules','Session_request_bindings'];
 if(permissions?.length!==4||tables.some(name=>permissions.filter(p=>p.table_name===name&&p.can_insert===0&&p.can_update===0&&p.can_delete===0).length!==1))throw new AccessError('Direct scheduling writes must remain denied.',503);
}
function createSqlSessionAdapter({connect=withConnection,capabilities=phase7,boundaryApproval=approval,targetContract=null,verifyTarget=assertCandidate}={}){
 const available=targetContract!==null&&targetContract.fixture_only!==true&&capabilities.sessions===true&&boundaryApproval.approved===true&&/^[a-f0-9]{64}$/.test(boundaryApproval.definitionSha256||'');
 return Object.freeze({available,
  async commit(context,body,key){
   if(!available)throw new AccessError('Session creation remains disabled pending database compatibility and security approval.',405);
   if(context.role!=='Volunteer'||!validId(context.personId))throw new AccessError('Volunteer authentication required.',403);
   if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[1-5][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key||''))throw new AccessError('A UUID operation key is required.',400);
   return connect(async(pool,sql)=>{
    const transaction=new sql.Transaction(pool);let ended=false;transaction.on('rollback',()=>{ended=true;});
    await transaction.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    const query=async text=>(await new sql.Request(transaction).query(text)).recordsets;
    try{
     const [lock]=await query(`DECLARE @result int;EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000;SELECT @result AS result;`);
     if(lock[0].result<0)throw new AccessError('Scheduling is busy. Retry the unchanged operation.',409);
     verifyTarget(await query(SCHEMA_QUERY),targetContract);
     assertBoundary(await query(SECURE_BOUNDARY_QUERY),boundaryApproval);
     const [statuses]=await query('SELECT status_id,status_name FROM dbo.Statuses WITH (UPDLOCK,HOLDLOCK);');
     resolveStatus(statuses,'approved');resolveStatus(statuses,'scheduled');
     const [slots]=await query('SELECT slot_id,timeslot FROM dbo.Timeslots WITH (UPDLOCK,HOLDLOCK);');
     const plan=schedulePlan(body,slots,new Date(0));
     if(context.libraryId!=null&&context.libraryId!==plan.library_id)throw new AccessError('Access denied for this library.',403);
     const request=new sql.Request(transaction);
     request.input('person_id',sql.Int,context.personId);request.input('operation_key',sql.UniqueIdentifier,key.toLowerCase());
     request.input('payload',sql.NVarChar(sql.MAX),JSON.stringify({...body,...{session_title:plan.session_title,platform:plan.platform,join_link:plan.join_link,note:plan.note}}));
     const result=await request.execute(PROCEDURE),rows=result.recordsets?.[0],row=rows?.[0];
     if(rows?.length!==1||!validId(row.session_id)||typeof row.created!=='boolean'||typeof row.replayed!=='boolean'||row.created===row.replayed||row.linked_requests!==plan.request_ids.length||(row.created&&row.status_id!==1))throw new AccessError('Scheduling returned an invalid result; transaction aborted.',503);
     if(ended)throw new AccessError('Scheduling was rolled back.',503);
     await transaction.commit();ended=true;
     const {created,replayed,linked_requests,...session}=row;
     return {created,replayed,linked_requests,session};
    }catch(error){
     if(!ended)await transaction.rollback().catch(()=>{});
     if([547,2601,2627,1205,1222,51001].includes(error.number))throw new AccessError('The scheduling operation conflicts with current records. Retry with the same operation key.',409);
     throw error;
    }
   });
  },
 });
}
module.exports={createSqlSessionAdapter,assertBoundary,definitionHash,candidateDefinition,SECURE_BOUNDARY_QUERY,PROCEDURE};
