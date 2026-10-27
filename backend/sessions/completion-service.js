'use strict';
// Separate opt-in, original-schema lifecycle action. A completed session is
// not proof of attendance and never posts credits or touches transactions.
const {withConnection}=require('../database/connection');
const {SCHEMA_QUERY}=require('../database/schema');
const {detectStage,scopeSql}=require('../database/stages');
const {AccessError,validId}=require('../auth/authorization');
const {resolveStatus}=require('../auth/statuses');
const {SESSION_CTE,REQUIRED_STAGE}=require('./repository');
const {civilDate,minutes}=require('./validation');

const MODE='existing-schema';
function endInstant(record){
  const date=civilDate(record?.session_date),start=minutes(record?.start_time),end=minutes(record?.end_time);
  if(!date||start===null||end===null||start<600||end>1080||end<=start)return null;
  const hour=String(Math.floor(end/60)).padStart(2,'0');
  const minute=String(end%60).padStart(2,'0');
  const stamp=Date.parse(date+'T'+hour+':'+minute+':00+02:00');
  return Number.isFinite(stamp)?stamp:null;
}
function canCompleteSession(record,now=new Date()){
  return [1,2].includes(record?.status_id)&&endInstant(record)!==null&&endInstant(record)<=now.valueOf();
}
async function completeInReviewedSchema({connect=withConnection,now=()=>new Date()}={},context,sessionId,body){
  if(context?.role!=='Operator'||!validId(context.personId)||!validId(context.libraryId))throw new AccessError('Librarian login and assigned library are required.',403);
  if(!validId(sessionId))throw new AccessError('Invalid session ID.',400);
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==0)throw new AccessError('No session fields or credits can be submitted here.',400);
  return connect(async(pool,sql)=>{
    const tx=new sql.Transaction(pool);let ended=false;
    tx.on('rollback',()=>{ended=true;});
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    async function query(statement,parameters={}){
      const request=new sql.Request(tx);
      for(const [key,value] of Object.entries(parameters)){
        if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(key))throw Error('Invalid query parameter name.');
        request.input(key,typeof value==='number'?sql.Int:sql.NVarChar(sql.MAX),value);
      }
      return request.query(statement);
    }
    try{
      const lock=await query("DECLARE @result int; EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000; SELECT @result AS result;");
      if(!Number.isInteger(lock.recordset?.[0]?.result)||lock.recordset[0].result<0)throw new AccessError('The library is busy. Please retry.',409);
      if(detectStage((await query(SCHEMA_QUERY)).recordsets)!==REQUIRED_STAGE)
        throw new AccessError('The database does not match the reviewed session schema. Nothing was changed.',409);
      const parameters={personId:context.personId,libraryId:context.libraryId,role:'Operator',sessionId};
      // The production shared session CTE denies different-library sessions,
      // orphan/ambiguous participant links, and invalid memberships and roles.
      const scoped=await query(scopeSql(SESSION_CTE+' SELECT id,session_title,session_date,start_time,end_time,status_id,linked_requests,library_id FROM authorized WHERE id=@sessionId;',REQUIRED_STAGE),parameters);
      const rows=scoped.recordset;
      if(rows?.length!==1||rows[0].library_id!==context.libraryId)throw new AccessError('Session not found at your assigned library.',404);
      const session=rows[0];
      const statuses=(await query('SELECT status_id,status_name FROM dbo.Statuses WITH (UPDLOCK,HOLDLOCK);')).recordset;
      const scheduled=resolveStatus(statuses,'scheduled'),live=resolveStatus(statuses,'live'),completed=resolveStatus(statuses,'completed');
      if(session.status_id===completed){
        await tx.commit();ended=true;
        return {id:sessionId,status_id:completed,already_completed:true,message:'This session was already marked Completed. No attendance or credits were recorded.'};
      }
      if(![scheduled,live].includes(session.status_id))throw new AccessError('Only Scheduled or Live sessions may be completed.',409);
      const end=endInstant(session);
      const observed=now();
      if(end===null||!(observed instanceof Date)||!Number.isFinite(observed.valueOf())||end>observed.valueOf())
        throw new AccessError('The session must have a valid schedule and have ended before completion.',409);
      const changed=await query('UPDATE dbo.Online_sessions SET status_id=@completed OUTPUT INSERTED.session_id AS id,INSERTED.status_id FROM dbo.Online_sessions WHERE session_id=@sessionId AND status_id IN (@scheduled,@live);',
        {sessionId,scheduled,live,completed});
      if(changed.recordset?.length!==1||changed.recordset[0].id!==sessionId||changed.recordset[0].status_id!==completed)
        throw new AccessError('Session status changed while confirming completion. Refresh and retry.',409);
      await tx.commit();ended=true;
      return {id:sessionId,status_id:completed,already_completed:false,
        message:'Session marked Completed. Attendance and time credits were NOT automatically recorded.'};
    }catch(error){
      if(!ended)await tx.rollback().catch(()=>{});
      if([547,1205,1222].includes(error.number))throw new AccessError('Completion conflicted with another update. Nothing changed.',409);
      throw error;
    }
  });
}
function createSessionCompletionService({commit,enabled=process.env.SESSION_COMPLETION_MODE===MODE}={}){
  if(commit!==undefined&&typeof commit!=='function')throw Error('Invalid session completion adapter');
  const available=enabled===true;
  return Object.freeze({
    available,
    async complete(context,sessionId,body){
      if(!available)throw new AccessError('Session completion is not enabled for this application.',405);
      return (commit||((ctx,id,data)=>completeInReviewedSchema({},ctx,id,data)))(context,sessionId,body);
    },
  });
}
module.exports={MODE,endInstant,canCompleteSession,createSessionCompletionService,completeInReviewedSchema};
