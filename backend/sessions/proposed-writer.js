// REVIEW/REHEARSAL ONLY. Not imported by app routes; production gates stay false.
// Direct DML is denied to app principals. Activation needs a reviewed execute-only boundary.
const {createHash}=require('node:crypto');
const {AccessError,validId}=require('../auth/authorization');
const {schedulePlan,minutes}=require('./validation');
const {REQUEST_SOURCE}=require('./repository');
const {contract}=require('./proposed-contract');
const conflict=()=>new AccessError('Session scheduling conflicts with current records. Nothing was saved.',409);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function instant(date,time){const n=minutes(time);return `${date}T${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}:00+02:00`;}
function digest(plan,startId,endId,personId){return createHash('sha256').update(JSON.stringify({version:1,personId,startId,endId,...plan,request_ids:[...plan.request_ids].sort((a,b)=>a-b)})).digest('hex');}
// tx.query returns recordsets; tx is supplied exclusively by the guarded native rehearsal adapter.
async function scheduleInTransaction(tx,context,body,operationKey){
 if(context.role!=='Volunteer'||!validId(context.personId))throw new AccessError('Volunteer authentication required.',403);
 if(typeof operationKey!=='string'||!uuid.test(operationKey))throw new AccessError('A UUID operation key is required.',400);
 const key=operationKey.toLowerCase();
 const slots=(await tx.query('SELECT slot_id,timeslot FROM dbo.Timeslots WITH (UPDLOCK,HOLDLOCK);'))[0];
 // Validate shape independently of wall clock so a completed operation can be retried after its start.
 const plan=schedulePlan(body,slots,new Date(0));
 if(context.libraryId!=null&&context.libraryId!==plan.library_id)throw new AccessError('Access denied for this library.',403);
 const parameters={personId:context.personId,libraryId:plan.library_id,serviceId:plan.service_id};
 const eligible=(await tx.query(`WITH candidates AS (${REQUEST_SOURCE}) SELECT * FROM candidates
 WHERE volunteer_person_id=@personId AND library_id=@libraryId AND service_id=@serviceId;`,parameters))[0];
 const requests=plan.request_ids.map(id=>{
  const matches=eligible.filter(r=>r.request_id===id);if(matches.length!==1)throw conflict();return matches[0];
 });
 const hash=digest(plan,Number(body.start_slot_id),Number(body.end_slot_id),context.personId);
 const existing=(await tx.query('SELECT * FROM dbo.Session_schedules WITH (UPDLOCK,HOLDLOCK) WHERE operation_key=CONVERT(uniqueidentifier,@key);',{key}))[0];
 if(existing.length){
  const row=existing[0];
  if(existing.length!==1||row.created_by_person_id!==context.personId||row.payload_hash.toString('hex')!==hash)throw conflict();
  const links=(await tx.query(`SELECT b.*,sm.request_id AS bridge_request_id,sm.service_id AS bridge_service_id,sm.session_id AS bridge_session_id
   FROM dbo.Sessions_meetings sm FULL JOIN dbo.Session_request_bindings b ON b.sr_id=sm.sr_id
   WHERE sm.session_id=@sessionId OR b.session_id=@sessionId;`,{sessionId:row.session_id}))[0];
  if(links.length!==requests.length||requests.some(r=>links.filter(b=>b.request_id===r.request_id&&b.llid===r.llid&&b.luid===r.luid&&b.library_id===r.library_id&&b.service_id===r.service_id&&b.bridge_request_id===r.request_id&&b.bridge_session_id===row.session_id&&b.bridge_service_id===r.service_id).length!==1))throw conflict();
  const records=(await tx.query('SELECT * FROM dbo.Online_sessions WHERE session_id=@sessionId;',{sessionId:row.session_id}))[0];
  if(records.length!==1)throw conflict();
  return {created:false,replayed:true,session:records[0],linked_requests:requests.length};
 }
 // An explicit UTC suffix avoids driver/local-time interpretation of datetime2.
 const [clock]=(await tx.query("SELECT CONVERT(varchar(33),SYSUTCDATETIME(),126)+'Z' AS now_utc;"))[0];
 schedulePlan(body,slots,new Date(clock.now_utc));
 const starts=instant(plan.session_date,plan.start_time),ends=instant(plan.session_date,plan.end_time);
 // Any historical bridge reserves its request. Unknown/cancelled rows are never silently reused.
 const overlaps=(await tx.query(`SELECT os.session_id,os.session_date,os.start_time,os.end_time FROM dbo.Online_sessions os
 WHERE EXISTS(SELECT 1 FROM dbo.Sessions_meetings sm
 LEFT JOIN dbo.Service_requests r ON r.request_id=sm.request_id
 LEFT JOIN dbo.Services bs ON bs.service_id=sm.service_id
 LEFT JOIN dbo.Services rs ON rs.service_id=r.service_id
 LEFT JOIN dbo.Volunteers_libraries bv ON bv.vlid=bs.vlid
 LEFT JOIN dbo.Volunteers_libraries rv ON rv.vlid=rs.vlid
 LEFT JOIN dbo.Volunteers bo ON bo.volunteer_id=bv.volunteer_id
 LEFT JOIN dbo.Volunteers ro ON ro.volunteer_id=rv.volunteer_id
 WHERE sm.session_id=os.session_id AND (bo.person_id=@personId OR ro.person_id=@personId
 OR r.luid IN (SELECT TRY_CONVERT(int,[value]) FROM OPENJSON(@luids))));`,{personId:context.personId,luids:JSON.stringify([...new Set(requests.map(r=>r.luid))])}))[0];
 const {civilDate}=require('./validation');
 for(const row of overlaps){
  const date=civilDate(row.session_date),a=minutes(row.start_time),b=minutes(row.end_time);
  if(!date||a===null||b===null||b<=a)throw conflict();
  if(Date.parse(instant(date,row.start_time))<Date.parse(ends)&&Date.parse(instant(date,row.end_time))>Date.parse(starts))throw conflict();
 }
 const reservations=(await tx.query(`SELECT TOP(1) sm.sr_id FROM dbo.Sessions_meetings sm
 WHERE sm.request_id IN (SELECT TRY_CONVERT(int,[value]) FROM OPENJSON(@ids));`,{ids:JSON.stringify(plan.request_ids)}))[0];
 if(reservations.length)throw conflict();
 const managed=(await tx.query(`SELECT TOP(1) ss.session_id FROM dbo.Session_schedules ss
 WHERE ss.starts_at<CONVERT(datetimeoffset(0),@ends) AND ss.ends_at>CONVERT(datetimeoffset(0),@starts)
 AND (ss.created_by_person_id=@personId OR EXISTS(SELECT 1 FROM dbo.Session_request_bindings b
 WHERE b.session_id=ss.session_id AND b.released_at_utc IS NULL AND b.luid IN (SELECT TRY_CONVERT(int,[value]) FROM OPENJSON(@luids))));`,{starts,ends,personId:context.personId,luids:JSON.stringify(requests.map(r=>r.luid))}))[0];
 if(managed.length)throw conflict();
 const statuses=(await tx.query("SELECT status_id FROM dbo.Statuses WHERE LOWER(LTRIM(RTRIM(status_name)))='scheduled';"))[0];
 if(statuses.length!==1)throw new AccessError('Exactly one reviewed Scheduled status is required. No reference data was created.',409);
 // Explicit collation/byte checks prevent lossy varchar conversion. SQL parameters remain Unicode.
 for(const [name,value]of Object.entries(plan)){
  const column=contract.columns.find(c=>c.table_name==='Online_sessions'&&c.column_name===name);
  if(!column||value===null||column.type_name!=='varchar')continue;
  if(!/^[A-Za-z0-9_]+$/.test(column.collation_name))throw Error('Invalid reviewed collation');
  const [row]=(await tx.query(`SELECT CONVERT(nvarchar(max),CONVERT(varchar(max),@value COLLATE ${column.collation_name})) AS roundtrip,DATALENGTH(CONVERT(varchar(max),@value COLLATE ${column.collation_name})) AS bytes;`,{value}))[0];
  if(row.roundtrip!==value||row.bytes>column.max_length)throw new AccessError('A session field exceeds the database encoding or length.',400);
 }
 const {library_id,service_id,request_ids,...values}=plan;
 const [session]=(await tx.query(`INSERT dbo.Online_sessions(session_title,session_date,start_time,end_time,platform,join_link,note,status_id)
 OUTPUT INSERTED.session_id VALUES(@session_title,@session_date,@start_time,@end_time,@platform,@join_link,@note,@status_id);`,{...values,status_id:statuses[0].status_id}))[0];
 if(!session||!validId(session.session_id))throw Error('Missing generated session identity');
 const sessionId=session.session_id;
 await tx.query(`INSERT dbo.Session_schedules(session_id,service_id,vlid,library_id,created_by_person_id,operation_key,payload_hash,starts_at,ends_at,lifecycle,created_at_utc)
 VALUES(@sessionId,@serviceId,@vlid,@libraryId,@personId,CONVERT(uniqueidentifier,@key),CONVERT(binary(32),@hash,2),CONVERT(datetimeoffset(0),@starts),CONVERT(datetimeoffset(0),@ends),'Scheduled',SYSUTCDATETIME());`,
 {sessionId,...parameters,vlid:requests[0].vlid,key,hash,starts,ends});
 for(const request of requests){
  // Bridge status has no reviewed attendance meaning: supply NULL explicitly, never infer participation.
  const [bridge]=(await tx.query(`INSERT dbo.Sessions_meetings(request_id,service_id,session_id,status_id,note)
   OUTPUT INSERTED.sr_id VALUES(@requestId,@serviceId,@sessionId,NULL,NULL);`,{requestId:request.request_id,serviceId:plan.service_id,sessionId}))[0];
  if(!bridge||!validId(bridge.sr_id))throw Error('Missing generated bridge identity');
  await tx.query(`INSERT dbo.Session_request_bindings(sr_id,session_id,request_id,service_id,luid,llid,library_id,released_at_utc,released_by_person_id,release_reason)
   VALUES(@srId,@sessionId,@requestId,@serviceId,@luid,@llid,@libraryId,NULL,NULL,NULL);`,
  {srId:bridge.sr_id,sessionId,requestId:request.request_id,serviceId:plan.service_id,luid:request.luid,llid:request.llid,libraryId:plan.library_id});
 }
 const records=(await tx.query('SELECT * FROM dbo.Online_sessions WHERE session_id=@sessionId;',{sessionId}))[0];
 if(records.length!==1)throw Error('Created session could not be read');
 return {created:true,replayed:false,session:records[0],linked_requests:requests.length};
}
module.exports={scheduleInTransaction,digest,instant};
