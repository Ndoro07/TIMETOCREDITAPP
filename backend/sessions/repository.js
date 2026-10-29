const {runQuery}=require('../database/read-query');
const {inspectSchema}=require('../database/schema');
const {detectStage}=require('../database/stages');
const {AccessError}=require('../auth/authorization');
const {schedulePlan,timeChoices,meetingLink,joinTiming,civilDate,checkLinkedSessionConflicts}=require('./validation');
const {statusSql,sessionLabelSql}=require('../auth/statuses');
const REQUIRED_STAGE='desktop-participants-v1';
const WRITE_REASON='Saving is off in this checkout. You can still validate a scheduling plan; no session will be saved.';
const READ_REASON='Session views require the reviewed Session_participants schema and complete metadata visibility.';
const normalized=alias=>`LOWER(LTRIM(RTRIM(${alias}.status_name)))`;
const roleCount=person=>`(SELECT COUNT(*) FROM (SELECT person_id FROM dbo.Itadmins UNION ALL SELECT person_id FROM dbo.Operators UNION ALL SELECT person_id FROM dbo.Volunteers UNION ALL SELECT person_id FROM dbo.Library_users) roles WHERE roles.person_id=${person})=1`;

// The same service/request/membership source is used for plans and every session view.
// Exact current membership is a read authorization fact, never historical attendance evidence.
const REQUEST_SOURCE=`SELECT r.request_id,r.service_id,r.luid,s.vlid,vl.library_id,l.library_name,s.service_name,
  vp.person_id AS volunteer_person_id,CONCAT(vp.first_name,' ',vp.last_name) AS volunteer,
  up.person_id AS user_person_id,um.llid,r.request_reason,
  CONCAT(up.first_name,' ',up.last_name) AS requester
  FROM dbo.Service_requests r JOIN dbo.Services s ON s.service_id=r.service_id
  JOIN dbo.Statuses rs ON rs.status_id=r.status_id JOIN dbo.Statuses ss ON ss.status_id=s.status_id
  JOIN dbo.Volunteers_libraries vl ON vl.vlid=s.vlid JOIN dbo.Libraries l ON l.library_id=vl.library_id
  JOIN dbo.Volunteers v ON v.volunteer_id=vl.volunteer_id JOIN dbo.Persons vp ON vp.person_id=v.person_id AND vp.role='Volunteer'
  JOIN dbo.Library_users u ON u.luid=r.luid JOIN dbo.Persons up ON up.person_id=u.person_id AND up.role='Library User'
  JOIN dbo.Libraryusers_libraries um ON um.luid=r.luid AND um.library_id=vl.library_id
  WHERE ${statusSql('rs','approved')} AND ${statusSql('ss','approved')}
    AND ${roleCount('vp.person_id')} AND ${roleCount('up.person_id')}
    AND (SELECT COUNT(*) FROM dbo.Libraryusers_libraries unique_um WHERE unique_um.luid=r.luid AND unique_um.library_id=vl.library_id /*active:unique_um*/)=1
    AND (SELECT COUNT(*) FROM dbo.Volunteers_libraries unique_vl WHERE unique_vl.volunteer_id=v.volunteer_id AND unique_vl.library_id=vl.library_id /*active:unique_vl*/)=1
    /*active:vl*/ /*active:um*/`;
const SESSION_CTE=`WITH approved_requests AS (${REQUEST_SOURCE}),
  valid_links AS (SELECT sm.PARTICIPANT_ID AS participant_id,sm.SESSION_ID AS session_id,ar.* FROM dbo.Session_participants sm
    JOIN approved_requests ar ON ar.request_id=sm.REQUEST_ID),
  bindings AS (SELECT session_id,MIN(service_id) AS service_id,MIN(vlid) AS vlid,MIN(library_id) AS library_id,
    MIN(volunteer_person_id) AS volunteer_person_id,COUNT(*) AS linked_requests
    FROM valid_links GROUP BY session_id
    HAVING MIN(service_id)=MAX(service_id) AND MIN(vlid)=MAX(vlid) AND MIN(library_id)=MAX(library_id)
      AND COUNT(*)=COUNT(DISTINCT request_id)),
  authorized AS (SELECT os.session_id AS id,os.session_title,s.service_name,b.service_id,b.library_id,l.library_name,
      CONCAT(vp.first_name,' ',vp.last_name) AS volunteer,os.session_date,os.start_time,os.end_time,os.platform,
      os.note,os.status_id,${sessionLabelSql('os')} AS status_name,b.linked_requests,os.join_link,
      CASE WHEN (${statusSql('st','scheduled')}) OR (${statusSql('st','live')}) THEN 1 ELSE 0 END AS status_matches
    FROM dbo.Online_sessions os JOIN bindings b ON b.session_id=os.session_id
    JOIN dbo.Services s ON s.service_id=b.service_id JOIN dbo.Libraries l ON l.library_id=b.library_id
    JOIN dbo.Persons vp ON vp.person_id=b.volunteer_person_id LEFT JOIN dbo.Statuses st ON st.status_id=os.status_id
    WHERE NOT EXISTS(SELECT 1 FROM dbo.Session_participants dirty WHERE dirty.SESSION_ID=os.session_id
      AND NOT EXISTS(SELECT 1 FROM valid_links good WHERE good.participant_id=dirty.PARTICIPANT_ID))
    AND NOT EXISTS(SELECT 1 FROM dbo.Session_participants assigned
      JOIN dbo.Session_participants duplicate_assignment ON duplicate_assignment.REQUEST_ID=assigned.REQUEST_ID
        AND duplicate_assignment.SESSION_ID<>assigned.SESSION_ID
      WHERE assigned.SESSION_ID=os.session_id)
    AND (@libraryId IS NULL OR b.library_id=@libraryId)
    AND EXISTS(SELECT 1 FROM dbo.Persons actor WHERE actor.person_id=@personId AND actor.role=@role AND ${roleCount('actor.person_id')}
      AND ((@role='Admin' AND EXISTS(SELECT 1 FROM dbo.Itadmins a WHERE a.person_id=actor.person_id AND a.library_id=b.library_id))
        OR (@role='Operator' AND EXISTS(SELECT 1 FROM dbo.Operators o WHERE o.person_id=actor.person_id AND o.library_id=b.library_id))
        OR (@role='Volunteer' AND b.volunteer_person_id=actor.person_id)
        OR (@role='Library User' AND EXISTS(SELECT 1 FROM valid_links mine WHERE mine.session_id=os.session_id AND mine.user_person_id=actor.person_id)))))`;
function createSessionRepository({query=runQuery,inspect=inspectSchema,now=()=>new Date(),verifySchema=detectStage}={}) {
  // Session-wide anti-joins must see stable bindings, including against non-app writers.
  // Range/read locks hold metadata, eligibility checks and returned rows in one transaction.
  const read=(sql,parameters)=>query(sql,parameters,{requiredStage:REQUIRED_STAGE,serializable:true});
  async function availability() {
    try {return verifySchema(await inspect())===REQUIRED_STAGE?{available:true}:{available:false,reason:READ_REASON};}
    catch {return {available:false,reason:READ_REASON};}
  }
  async function list(context,options={page:1,pageSize:20}) {
    const state=await availability();if(!state.available)return {...state,rows:[],total:null};
    const parameters={...context,libraryId:context.libraryId??null,search:options.search||'',offset:(options.page-1)*options.pageSize,pageSize:options.pageSize};
    const filters=[`(@search='' OR CHARINDEX(@search,CONCAT(session_title,' ',service_name,' ',volunteer,' ',platform,' ',library_name))>0)`];
    if(options.id){parameters.id=options.id;filters.push('id=@id');}
    if(options.status){parameters.status=options.status;filters.push('LOWER(LTRIM(RTRIM(status_name)))=LOWER(@status)');}
    for(const key of ['dateFrom','dateTo'])if(options[key]){
      if(!civilDate(options[key]))throw new AccessError('Use an ISO date for session date filters.',400);
      parameters[key]=options[key];filters.push(`TRY_CONVERT(date,session_date,23)${key==='dateFrom'?'>=':'<='}@${key}`);
    }
    if(options.dateFrom&&options.dateTo&&options.dateFrom>options.dateTo)throw new AccessError('The end date must follow the start date.',400);
    const where=filters.join(' AND ');
    const result=await read(`${SESSION_CTE} SELECT COUNT(*) AS total FROM authorized WHERE ${where};
      ${SESSION_CTE} SELECT * FROM authorized WHERE ${where} ORDER BY id DESC OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;`,parameters);
    const rows=result[1].map(({join_link,status_matches,...row})=>{
      const isOwner=context.role==='Volunteer',isLearner=context.role==='Library User';
      const active=status_matches===1&&[1,2].includes(row.status_id)&&['scheduled','live'].includes(row.status_name?.trim().toLowerCase());
      const safe=meetingLink(join_link);
      // Only a verified Library User gets join eligibility. The actual join
      // endpoint independently checks authorization, status and time again.
      const timing=!isLearner?'unavailable'
        :row.status_id===6?'completed'
        :row.status_id===7?'cancelled'
        :row.status_id===8?'processed'
        :active&&safe?joinTiming(row,now()):'unavailable';
      const canJoin=isLearner&&timing==='open';
      const linkNote=isLearner?
        timing==='upcoming'?'Join opens 10 minutes before the session starts (South African time).':
        timing==='ended'?'This session has ended.':
        timing==='completed'?'This session is Completed. Joining is closed; attendance is handled separately by a Librarian.':
        timing==='cancelled'?'This session was Cancelled. Joining is closed.':
        timing==='processed'?'This session has already been processed. Joining is closed.':
        timing==='invalid'?'The session schedule needs review before joining.':
        'Joining is unavailable for this session.':
        'Meeting links are not included in read-only oversight.';
      return {...row,join_available:canJoin,
        ...(isLearner?{join_state:timing}:{}),
        ...((isOwner&&safe||canJoin)?{meeting_link:safe}:{}),
        participation_note:'Linked requests are planned learners, not verified attendance. No outcomes or credits are inferred.',
        ...(!isOwner&&!canJoin?{link_note:linkNote}:{})};
    });
    return {available:true,rows,total:result[0][0].total,page:options.page,pageSize:options.pageSize,scope:'verified-session-bindings',writingEnabled:false};
  }
  async function planningOptions(context) {
    const state=await availability();if(!state.available)return {...state,rows:[],total:null};
    if(context.role!=='Volunteer')throw new AccessError('Only Volunteers can validate scheduling plans.');
    const result=await read(`WITH candidates AS (${REQUEST_SOURCE})
      SELECT * FROM candidates c WHERE c.volunteer_person_id=@personId AND (@libraryId IS NULL OR c.library_id=@libraryId)
        AND NOT EXISTS(SELECT 1 FROM dbo.Session_participants existing WHERE existing.REQUEST_ID=c.request_id)
      ORDER BY service_id,request_id;
      SELECT slot_id,timeslot FROM dbo.Timeslots ORDER BY slot_id;`,{personId:context.personId,libraryId:context.libraryId??null});
    // Only services with eligible requests appear; no unrelated user information is returned.
    const services=[...new Map(result[0].map(r=>[r.service_id,{service_id:r.service_id,service_name:r.service_name,library_id:r.library_id,library_name:r.library_name}])).values()];
    return {available:true,writingEnabled:false,reason:WRITE_REASON,services,
      requests:result[0].map(r=>({request_id:r.request_id,service_id:r.service_id,library_id:r.library_id,requester:r.requester,request_reason:r.request_reason})),
      timeslots:timeChoices(result[1]),rows:[],total:0};
  }
  async function summary(context) {
    const state=await availability();if(!state.available)return {...state,total:null,byStatus:null};
    const [rows]=await read(`${SESSION_CTE} SELECT COALESCE(status_name,'Unspecified') AS label,COUNT(*) AS value FROM authorized GROUP BY status_name;`,{...context,libraryId:context.libraryId??null});
    return {available:true,total:rows.reduce((sum,row)=>sum+row.value,0),byStatus:rows};
  }
  async function validatePlan(context,body) {
    const options=await planningOptions(context);
    if(!options.available)throw new AccessError(options.reason,409);
    const plan=schedulePlan(body,options.timeslots,now());
    if(context.libraryId&&plan.library_id!==context.libraryId)throw new AccessError('Access denied for this library.');
    if(!options.services.some(s=>s.service_id===plan.service_id&&s.library_id===plan.library_id)
      ||plan.request_ids.some(id=>!options.requests.some(r=>r.request_id===id&&r.service_id===plan.service_id&&r.library_id===plan.library_id)))throw new AccessError('The selected service or requests are not eligible within your registered library.',404);
    // The candidate identities are derived from approved requests using the same
    // exact role/library/ownership source as the scheduling form, not browser IDs.
    // No unrelated session details are returned to the Volunteer.
    const keys=plan.request_ids.map((_,i)=>'@request'+i).join(',');
    const values=Object.fromEntries(plan.request_ids.map((id,i)=>['request'+i,id]));
    const [linkedSchedules]=await read(`WITH selected_requests AS (
      SELECT DISTINCT candidate.luid FROM (${REQUEST_SOURCE}) candidate
      WHERE candidate.volunteer_person_id=@personId AND candidate.library_id=@libraryId
        AND candidate.service_id=@serviceId AND candidate.request_id IN (${keys})
    )
    SELECT DISTINCT os.session_id,os.session_date,os.start_time,os.end_time
    FROM dbo.Online_sessions os
    JOIN dbo.Session_participants member_link ON member_link.SESSION_ID=os.session_id
    LEFT JOIN dbo.Service_requests linked_request ON linked_request.request_id=member_link.REQUEST_ID
    LEFT JOIN dbo.Services linked_service ON linked_service.service_id=linked_request.service_id
    LEFT JOIN dbo.Volunteers_libraries linked_vl ON linked_vl.vlid=linked_service.vlid
    LEFT JOIN dbo.Volunteers linked_owner ON linked_owner.volunteer_id=linked_vl.volunteer_id
    WHERE linked_owner.person_id=@personId
      OR EXISTS(SELECT 1 FROM selected_requests selected WHERE selected.luid=linked_request.luid);`,
      {personId:context.personId,libraryId:plan.library_id,serviceId:plan.service_id,...values});
    checkLinkedSessionConflicts(plan,linkedSchedules);
    return {valid:true,saved:false,writingEnabled:false,reason:WRITE_REASON,plan,linked_requests:plan.request_ids.length,
      previewOnly:true,conflictScope:'currently linked sessions',
      message:'Plan validated; no overlap found among currently linked sessions for this Volunteer or the selected learners. No session was created, no places were reserved, and no credits changed. Conflicts must be rechecked before any future save.'};
  }
  return {availability,list,summary,planningOptions,validatePlan};
}
module.exports={createSessionRepository,SESSION_CTE,REQUEST_SOURCE,REQUIRED_STAGE,WRITE_REASON,READ_REASON};
