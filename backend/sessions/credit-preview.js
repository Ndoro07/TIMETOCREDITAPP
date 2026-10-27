'use strict';
// Read-only credit planning. Linked requests are NOT proof of attendance.
// The app cannot process credits until verified attendance and an idempotent
// settlement ledger exist, so this module intentionally contains no writes.
const {runQuery}=require('../database/read-query');
const {AccessError,validId}=require('../auth/authorization');
const {SESSION_CTE,REQUIRED_STAGE}=require('./repository');
const {STATUS_IDS}=require('../auth/statuses');

const CREDIT_PREVIEW_SQL=[
SESSION_CTE,
'SELECT id,session_title,session_date,start_time,end_time,status_id,service_id,library_id,library_name,linked_requests FROM authorized WHERE id=@sessionId;',
SESSION_CTE,
'SELECT vl.participant_id,vl.request_id,vl.requester,vl.service_id,vl.library_id,vl.luid,vl.llid,vl.vlid,s.time_credit AS service_credits,',
'lu.credit_balance AS learner_balance,vm.credit_balance AS volunteer_balance',
'FROM valid_links vl',
'JOIN authorized a ON a.id=vl.session_id AND a.library_id=vl.library_id',
'JOIN dbo.Services s ON s.service_id=vl.service_id',
'JOIN dbo.Libraryusers_libraries lu ON lu.llid=vl.llid AND lu.luid=vl.luid AND lu.library_id=vl.library_id',
'JOIN dbo.Volunteers_libraries vm ON vm.vlid=vl.vlid AND vm.library_id=vl.library_id',
'WHERE vl.session_id=@sessionId AND vl.library_id=@libraryId ORDER BY vl.participant_id;',
"SELECT ttid,type_name FROM dbo.Transaction_types WHERE LOWER(LTRIM(RTRIM(type_name))) IN ('earned','spent') OR ttid IN (1,2);",
].join('\n');

function normalizeTypes(rows){
  if(!Array.isArray(rows))throw new AccessError('Transaction type information is unavailable.',409);
  const matches=rows.map(t=>({id:t.ttid,name:typeof t.type_name==='string'?t.type_name.trim().toLowerCase():''}));
  if(matches.length!==2||matches.filter(r=>r.id===1&&r.name==='earned').length!==1||
     matches.filter(r=>r.id===2&&r.name==='spent').length!==1)
    return {ready:false,reason:'Transaction types must be uniquely defined as Earned (ID 1) and Spent (ID 2).'};
  return {ready:true,earned_id:1,spent_id:2};
}

function buildPreview(record,linked,types){
  if(!Array.isArray(linked)||linked.length!==record.linked_requests||!Number.isInteger(record.linked_requests)||
     record.linked_requests<1||record.linked_requests>100)
    throw new AccessError('The session participant list is inconsistent. No credit preview is available.',409);
  const seen=new Set(),learners=[],balances=[],serviceCredits=[];
  for(const r of linked){
    if(!validId(r.participant_id)||!validId(r.request_id)||seen.has(r.request_id)||
       r.library_id!==record.library_id||r.service_id!==record.service_id)
      throw new AccessError('Inconsistent session relationships. Nothing was changed.',409);
    seen.add(r.request_id);
    if(r.service_credits!=null)serviceCredits.push(r.service_credits);
    balances.push(r.volunteer_balance);
    const balance=Number.isSafeInteger(r.learner_balance)&&r.learner_balance>=0?r.learner_balance:null;
    const charge=Number.isSafeInteger(r.service_credits)&&r.service_credits>0?r.service_credits:null;
    learners.push({
      participant_id:r.participant_id,
      request_id:r.request_id,
      requester:r.requester,
      service_credits:charge,
      current_learner_balance:balance,
      enough_credits:charge!==null&&balance!==null&&balance>=charge,
      attendance:'Not confirmed',
    });
  }
  const credit=serviceCredits.length===linked.length&&serviceCredits.every(v=>Number.isSafeInteger(v)&&v>0&&v===serviceCredits[0])?serviceCredits[0]:null;
  const volunteerBalance=balances.length===linked.length&&balances.every(v=>Number.isSafeInteger(v)&&v>=0&&v===balances[0])?balances[0]:null;
  const potential=credit!==null&&Number.isSafeInteger(credit*linked.length)?credit*linked.length:null;
  const warnings=[
    'Linked requests are not proof of attendance. No one has been marked Present or Absent.',
    'This preview performs no transfers. Credit processing requires a Librarian to select every learner\'s attendance and explicitly confirm the protected settlement action.',
  ];
  if(!types.ready)warnings.push(types.reason);
  if(credit===null)warnings.push('The service must have one consistent positive integer credit amount.');
  if(volunteerBalance===null)warnings.push('The Volunteer library-specific balance is missing or inconsistent.');
  if(learners.some(l=>!l.enough_credits))warnings.push('At least one learner has insufficient or unknown available credits.');
  return {
    available:true,preview_only:true,can_confirm_attendance:false,can_process_credits:false,
    session:{id:record.id,title:record.session_title,date:record.session_date,
      status_id:record.status_id,library:record.library_name,linked_requests:record.linked_requests},
    earned_type_id:types.ready?types.earned_id:null,
    spent_type_id:types.ready?types.spent_id:null,
    service_credits:credit,
    current_volunteer_balance:volunteerBalance,
    maximum_potential_earned:potential,
    learners,warnings,
  };
}
function createCreditPreviewService({query=runQuery}={}){
  return Object.freeze({
    async preview(context,sessionId){
      if(context?.role!=='Operator'||!validId(context.personId)||!validId(context.libraryId))
        throw new AccessError('Librarian authentication is required.',403);
      if(!validId(sessionId))throw new AccessError('Invalid session.',400);
      const [sessions,participants,types]=await query(CREDIT_PREVIEW_SQL,{
        personId:context.personId,libraryId:context.libraryId,role:'Operator',sessionId
      },{requiredStage:REQUIRED_STAGE,serializable:true});
      if(sessions?.length!==1||sessions[0].library_id!==context.libraryId)
        throw new AccessError('Completed session not found at your assigned library.',404);
      if(sessions[0].status_id!==STATUS_IDS.completed)
        throw new AccessError('The session must be Completed before preparing credits.',409);
      return buildPreview(sessions[0],participants,normalizeTypes(types));
    }
  });
}
module.exports={CREDIT_PREVIEW_SQL,normalizeTypes,buildPreview,createCreditPreviewService};
