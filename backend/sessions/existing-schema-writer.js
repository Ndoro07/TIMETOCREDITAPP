'use strict';
// Explicit local-project mode for the exact reviewed desktop-participants-v1 schema.
// Creates one Online_sessions row and one Session_participants link per approved request.
// This mode does not migrate a database, record attendance, or post time credits.
const {withConnection}=require('../database/connection');
const {SCHEMA_QUERY}=require('../database/schema');
const {detectStage,scopeSql}=require('../database/stages');
const {AccessError,validId}=require('../auth/authorization');
const {REQUEST_SOURCE,REQUIRED_STAGE}=require('./repository');
const {schedulePlan,checkLinkedSessionConflicts}=require('./validation');
const {resolveStatus}=require('../auth/statuses');

const conflict=()=>new AccessError('These requests or session times have changed or are already booked. Nothing new was saved. Refresh and choose another plan.',409);
const MAX=Object.freeze({session_title:150,session_date:20,start_time:15,end_time:15,platform:200,join_link:1050,note:300});
function sameText(a,b){return (a??null)===(b??null);}
function identicalSession(record,plan,scheduled){
  return record.status_id===scheduled &&
    ['session_title','session_date','start_time','end_time','platform','join_link','note'].every(key=>sameText(record[key],plan[key]));
}
function paramQuery(tx,sql,statement,parameters={}){
  const request=new sql.Request(tx);
  for(const [name,value] of Object.entries(parameters)){
    if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(name))throw Error('Invalid SQL parameter name.');
    request.input(name,typeof value==='number'?sql.Int:sql.NVarChar(sql.MAX),value);
  }
  return request.query(statement);
}
async function requireSafeVarchar(tx,sql,field,value){
  if(value===null||value===undefined)return;
  if(typeof value!=='string')throw new AccessError('Invalid session field.',400);
  const result=await paramQuery(tx,sql,
    'SELECT CONVERT(nvarchar(max),CONVERT(varchar(max),@value COLLATE SQL_Latin1_General_CP1_CI_AS)) AS roundtrip, DATALENGTH(CONVERT(varchar(max),@value COLLATE SQL_Latin1_General_CP1_CI_AS)) AS bytes;',
    {value});
  const row=result.recordset?.[0];
  if(!row||row.roundtrip!==value||row.bytes>MAX[field])throw new AccessError('Session details contain unsupported characters or exceed database field limits.',400);
}
async function createInReviewedSchema({connect=withConnection}={},context,body,operationKey){
  if(context.role!=='Volunteer'||!validId(context.personId))throw new AccessError('Volunteer login required.',403);
  if(typeof operationKey!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(operationKey))
    throw new AccessError('A valid session operation key is required.',400);
  return connect(async(pool,sql)=>{
    const tx=new sql.Transaction(pool);let ended=false;
    tx.on('rollback',()=>{ended=true;});
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    try {
      const lock=await paramQuery(tx,sql,
        "DECLARE @result int; EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000; SELECT @result AS result;");
      if(lock.recordset?.[0]?.result<0||!Number.isInteger(lock.recordset?.[0]?.result))throw new AccessError('Scheduling is busy. Retry in a moment.',409);
      const metadata=await paramQuery(tx,sql,SCHEMA_QUERY);
      if(detectStage(metadata.recordsets)!==REQUIRED_STAGE)throw new AccessError('The database does not match the reviewed session schema. Nothing was saved.',409);

      const statuses=(await paramQuery(tx,sql,'SELECT status_id,status_name FROM dbo.Statuses WITH (UPDLOCK,HOLDLOCK);')).recordset;
      resolveStatus(statuses,'approved');
      const scheduledId=resolveStatus(statuses,'scheduled');
      const slots=(await paramQuery(tx,sql,'SELECT slot_id,timeslot FROM dbo.Timeslots WITH (UPDLOCK,HOLDLOCK);')).recordset;
      // Allow an identical committed operation to be replayed even after its start.
      const plan=schedulePlan(body,slots,new Date(0));
      if(context.libraryId!=null&&context.libraryId!==plan.library_id)throw new AccessError('Access denied for this library.',403);

      const ids=Object.fromEntries(plan.request_ids.map((value,index)=>['request'+index,value]));
      const selected=plan.request_ids.map((_,index)=>'@request'+index).join(',');
      const args={personId:context.personId,libraryId:plan.library_id,serviceId:plan.service_id,...ids};
      const candidateSql='WITH candidates AS ('+REQUEST_SOURCE+') SELECT * FROM candidates WHERE volunteer_person_id=@personId AND library_id=@libraryId AND service_id=@serviceId AND request_id IN ('+selected+');';
      const candidates=(await paramQuery(tx,sql,scopeSql(candidateSql,REQUIRED_STAGE),args)).recordset;
      const requests=plan.request_ids.map(requestId=>{
        const matches=candidates.filter(row=>row.request_id===requestId);
        if(matches.length!==1)throw conflict();
        return matches[0];
      });

      const assigned=(await paramQuery(tx,sql,
        'SELECT REQUEST_ID,SESSION_ID FROM dbo.Session_participants WITH (UPDLOCK,HOLDLOCK) WHERE REQUEST_ID IN ('+selected+');',ids)).recordset;
      if(assigned.length){
        // The only safe replay without new database columns is a byte-for-byte
        // identical plan for the exact complete set of already-linked requests.
        if(assigned.length!==plan.request_ids.length ||
           new Set(assigned.map(row=>row.SESSION_ID)).size!==1 ||
           plan.request_ids.some(requestId=>assigned.filter(row=>row.REQUEST_ID===requestId).length!==1))throw conflict();
        const sessionId=assigned[0].SESSION_ID;
        const existing=(await paramQuery(tx,sql,
          'SELECT * FROM dbo.Online_sessions WITH (UPDLOCK,HOLDLOCK) WHERE session_id=@sessionId;',{sessionId})).recordset;
        const links=(await paramQuery(tx,sql,
          'SELECT REQUEST_ID FROM dbo.Session_participants WITH (UPDLOCK,HOLDLOCK) WHERE SESSION_ID=@sessionId;',{sessionId})).recordset;
        if(existing.length!==1||links.length!==requests.length||
          links.some(link=>!plan.request_ids.includes(link.REQUEST_ID))||
          !identicalSession(existing[0],plan,scheduledId))throw conflict();
        await tx.commit();ended=true;
        return {created:false,replayed:true,session:existing[0],linked_requests:requests.length};
      }

      // Never trust an earlier browser preview: time and eligibility were checked
      // under this same serializable transaction, before an actual INSERT.
      schedulePlan(body,slots,new Date());
      const linkedSql='WITH selected_requests AS (SELECT DISTINCT c.luid FROM ('+REQUEST_SOURCE+') c WHERE c.volunteer_person_id=@personId AND c.library_id=@libraryId AND c.service_id=@serviceId AND c.request_id IN ('+selected+')) '+
        'SELECT DISTINCT os.session_id,os.session_date,os.start_time,os.end_time FROM dbo.Online_sessions os WITH (UPDLOCK,HOLDLOCK) '+
        'JOIN dbo.Session_participants member_link WITH (UPDLOCK,HOLDLOCK) ON member_link.SESSION_ID=os.session_id '+
        'LEFT JOIN dbo.Service_requests linked_request ON linked_request.request_id=member_link.REQUEST_ID '+
        'LEFT JOIN dbo.Services linked_service ON linked_service.service_id=linked_request.service_id '+
        'LEFT JOIN dbo.Volunteers_libraries linked_vl ON linked_vl.vlid=linked_service.vlid '+
        'LEFT JOIN dbo.Volunteers linked_owner ON linked_owner.volunteer_id=linked_vl.volunteer_id '+
        'WHERE linked_owner.person_id=@personId OR EXISTS (SELECT 1 FROM selected_requests selected WHERE selected.luid=linked_request.luid);';
      const linked=(await paramQuery(tx,sql,scopeSql(linkedSql,REQUIRED_STAGE),args)).recordset;
      checkLinkedSessionConflicts(plan,linked);

      for(const field of Object.keys(MAX))await requireSafeVarchar(tx,sql,field,plan[field]);
      const values=Object.fromEntries(['session_title','session_date','start_time','end_time','platform','join_link','note'].map(field=>[field,plan[field]]));
      const inserted=(await paramQuery(tx,sql,
        'INSERT dbo.Online_sessions(session_title,session_date,start_time,end_time,platform,join_link,note,status_id) '+
        'OUTPUT INSERTED.session_id VALUES(@session_title,@session_date,@start_time,@end_time,@platform,@join_link,@note,@status_id);',
        {...values,status_id:scheduledId})).recordset;
      const sessionId=inserted?.[0]?.session_id;
      if(inserted.length!==1||!validId(sessionId))throw Error('Session identity could not be created.');
      for(const request of requests){
        await paramQuery(tx,sql,'INSERT dbo.Session_participants(SESSION_ID,REQUEST_ID) VALUES(@sessionId,@requestId);',
          {sessionId,requestId:request.request_id});
      }
      const rows=(await paramQuery(tx,sql,'SELECT * FROM dbo.Online_sessions WHERE session_id=@sessionId;',{sessionId})).recordset;
      if(rows.length!==1)throw Error('Saved session could not be reloaded.');
      await tx.commit();ended=true;
      return {created:true,replayed:false,session:rows[0],linked_requests:requests.length};
    }catch(error){
      if(!ended)await tx.rollback().catch(()=>{});
      if([547,2601,2627,1205,1222].includes(error.number))throw conflict();
      throw error;
    }
  });
}
function createExistingSchemaWriter(options={}){
  return Object.freeze({commit:(context,body,key)=>createInReviewedSchema(options,context,body,key)});
}
module.exports={createExistingSchemaWriter,createInReviewedSchema,identicalSession,requireSafeVarchar};
