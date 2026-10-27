'use strict';
// Atomic, opt-in classroom credit settlement on the EXISTING reviewed SQL schema.
// A submitted Present/Absent decision is settled as request-scoped credit entries;
// no standalone attendance audit/absence row exists in this original database.
// Every write stays in one serializable transaction under the application write lock.
const {withConnection}=require('../database/connection');
const {SCHEMA_QUERY}=require('../database/schema');
const {detectStage,scopeSql}=require('../database/stages');
const {AccessError,validId}=require('../auth/authorization');
const {resolveStatus}=require('../auth/statuses');
const {SESSION_CTE,REQUIRED_STAGE}=require('./repository');
const {normalizeTypes}=require('./credit-preview');

const MODE='existing-schema',MAX_INT=2147483647;
const rejection=(message)=>new AccessError(message,409);

function parseAttendance(body){
  if(!body||typeof body!=='object'||Array.isArray(body)||
     Object.keys(body).length!==1||!Array.isArray(body.attendance))
    throw new AccessError('Send an attendance decision for every linked learner.',400);
  const rows=body.attendance;
  if(rows.length<1||rows.length>100)throw new AccessError('Choose between 1 and 100 learners.',400);
  const decisions=new Map();
  for(const entry of rows){
    if(!entry||typeof entry!=='object'||Array.isArray(entry)||
       Object.keys(entry).length!==2||!Object.hasOwn(entry,'request_id')||!Object.hasOwn(entry,'attended')||
       !validId(entry.request_id)||typeof entry.attended!=='boolean'||decisions.has(entry.request_id))
      throw new AccessError('Every linked request must have exactly one Present or Absent decision.',400);
    decisions.set(entry.request_id,entry.attended);
  }
  return decisions;
}
function assertSessionLinks(session,links,decisions){
  if(!Array.isArray(links)||links.length!==decisions.size||
     !Number.isInteger(session.linked_requests)||links.length!==session.linked_requests)
    throw rejection('The session participant list changed. Refresh before processing credits.');
  const seen=new Set(),memberships=new Set();
  for(const row of links){
    if(!validId(row.participant_id)||!validId(row.request_id)||seen.has(row.request_id)||
       !decisions.has(row.request_id)||!validId(row.llid)||!validId(row.luid)||!validId(row.vlid)||
       row.library_id!==session.library_id||row.service_id!==session.service_id)
      throw rejection('Unclear learner, service, or library relationships. No credits were processed.');
    seen.add(row.request_id);
    if(memberships.has(row.llid))throw rejection('Multiple requests for one learner require separate attendance review. No credits were processed.');
    memberships.add(row.llid);
  }
  const membershipsV=new Set(links.map(r=>r.vlid));
  if(membershipsV.size!==1)throw rejection('Volunteer membership is inconsistent. No credits were processed.');
  return links.filter(row=>decisions.get(row.request_id));
}
function calculateSettlement(session,links,decisions){
  const present=assertSessionLinks(session,links,decisions);
  if(!present.length)throw rejection('No learners were marked Present. Nothing was processed. Review the session outcome.');
  const amount=links[0].service_credits;
  if(!Number.isSafeInteger(amount)||amount<=0||amount>MAX_INT ||
     links.some(r=>r.service_credits!==amount))throw rejection('The service credit value is missing or inconsistent.');
  const balances=links.map(r=>r.volunteer_balance);
  const volunteerBalance=balances[0];
  if(!Number.isSafeInteger(volunteerBalance)||volunteerBalance<0||
     balances.some(v=>v!==volunteerBalance))throw rejection('The Volunteer credit balance is inconsistent.');
  const total=amount*present.length;
  if(!Number.isSafeInteger(total)||total>MAX_INT||volunteerBalance>MAX_INT-total)
    throw rejection('This credit transfer exceeds the permitted balance range.');
  for(const row of present)if(!Number.isSafeInteger(row.learner_balance)||row.learner_balance<amount)
    throw rejection('At least one attending learner has insufficient credits. Nothing was processed.');
  return {present,amount,total,volunteerMembershipId:present[0].vlid};
}
async function processInReviewedSchema({connect=withConnection,now=()=>new Date()}={},context,sessionId,body){
  if(context?.role!=='Operator'||!validId(context.personId)||!validId(context.libraryId))
    throw new AccessError('Only your library Librarian can process credits.',403);
  if(!validId(sessionId))throw new AccessError('Invalid session ID.',400);
  const decisions=parseAttendance(body);
  return connect(async(pool,sql)=>{
    const tx=new sql.Transaction(pool);let ended=false;
    tx.on('rollback',()=>{ended=true;});
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    async function query(statement,parameters={}){
      const request=new sql.Request(tx);
      for(const [name,value] of Object.entries(parameters)){
        if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(name))throw Error('Invalid SQL parameter.');
        request.input(name,typeof value==='number'?sql.Int:sql.NVarChar(sql.MAX),value);
      }
      return request.query(statement);
    }
    try{
      const lock=await query("DECLARE @result int; EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000; SELECT @result AS result;");
      if(!Number.isInteger(lock.recordset?.[0]?.result)||lock.recordset[0].result<0)throw rejection('The library is busy. Retry in a moment.');
      if(detectStage((await query(SCHEMA_QUERY)).recordsets)!==REQUIRED_STAGE)
        throw rejection('The database no longer matches the reviewed participant schema. No credits were processed.');
      const params={personId:context.personId,libraryId:context.libraryId,role:'Operator',sessionId};
      const first=await query(scopeSql(SESSION_CTE+
        ' SELECT id,service_id,library_id,linked_requests,status_id FROM authorized WHERE id=@sessionId;',REQUIRED_STAGE),params);
      const sessions=first.recordset;
      if(sessions?.length!==1||sessions[0].library_id!==context.libraryId)
        throw new AccessError('Session not found at your assigned library.',404);
      const session=sessions[0];
      const statuses=(await query('SELECT status_id,status_name FROM dbo.Statuses WITH (UPDLOCK,HOLDLOCK);')).recordset;
      const completedId=resolveStatus(statuses,'completed'),processedId=resolveStatus(statuses,'processed');
      if(session.status_id===processedId)throw rejection('Credits were already processed for this session. No balances were changed.');
      if(session.status_id!==completedId)throw rejection('Complete the session before processing attendance and credits.');

      const [types,operators,linked]=await Promise.all([
        query("SELECT ttid,type_name FROM dbo.Transaction_types WITH (UPDLOCK,HOLDLOCK) WHERE ttid IN (1,2) OR LOWER(LTRIM(RTRIM(type_name))) IN ('earned','spent');"),
        query('SELECT operator_id FROM dbo.Operators WITH (UPDLOCK,HOLDLOCK) WHERE person_id=@personId AND library_id=@libraryId;',params),
        query(scopeSql(SESSION_CTE+[
          ' SELECT vl.participant_id,vl.request_id,vl.library_id,vl.service_id,vl.luid,vl.llid,vl.vlid,',
          ' s.time_credit AS service_credits,',
          ' lm.credit_balance AS learner_balance,vm.credit_balance AS volunteer_balance',
          ' FROM valid_links vl JOIN authorized a ON a.id=vl.session_id AND a.library_id=vl.library_id',
          ' JOIN dbo.Services s ON s.service_id=vl.service_id',
          ' JOIN dbo.Libraryusers_libraries lm WITH (UPDLOCK,HOLDLOCK)',
          '   ON lm.llid=vl.llid AND lm.luid=vl.luid AND lm.library_id=vl.library_id',
          ' JOIN dbo.Volunteers_libraries vm WITH (UPDLOCK,HOLDLOCK)',
          '   ON vm.vlid=vl.vlid AND vm.library_id=vl.library_id',
          ' WHERE vl.session_id=@sessionId AND vl.library_id=@libraryId ORDER BY vl.participant_id;',
        ].join('\n'),REQUIRED_STAGE),params),
      ]);
      const names=normalizeTypes(types.recordset||[]);
      if(!names.ready)throw rejection(names.reason);
      if(operators.recordset?.length!==1||!validId(operators.recordset[0].operator_id))
        throw rejection('The Librarian assignment has changed.');
      const amount=calculateSettlement(session,linked.recordset,decisions);
      const ids=Object.fromEntries(linked.recordset.map((row,i)=>['request'+i,row.request_id]));
      const selected=Object.keys(ids).map(k=>'@'+k).join(',');
      // Any existing historic transaction on these requests makes reassessment unsafe.
      // The exclusive application lock and SERIALIZABLE transaction prevent an
      // in-app double posting even if two browser requests arrive simultaneously.
      const existing=(await query('SELECT transaction_id,request_id,ttid FROM dbo.Transactions WITH (UPDLOCK,HOLDLOCK) WHERE request_id IN ('+selected+');',ids)).recordset;
      if(existing.length)throw rejection('One or more linked requests already have transaction history. A Librarian must review them before new credits can be posted.');

      const observation=now(),date=observation instanceof Date&&Number.isFinite(observation.valueOf())?
        new Date(observation.valueOf()+2*60*60*1000).toISOString().slice(0,10):null;
      if(!date)throw rejection('The transaction date cannot be determined.');
      const operatorId=operators.recordset[0].operator_id;
      for(const row of amount.present){
        const debited=(await query('UPDATE dbo.Libraryusers_libraries SET credit_balance=credit_balance-@amount OUTPUT INSERTED.llid AS id WHERE llid=@llid AND luid=@luid AND library_id=@libraryId AND credit_balance>=@amount;',
          {amount:amount.amount,llid:row.llid,luid:row.luid,libraryId:context.libraryId})).recordset;
        if(debited?.length!==1)throw rejection('A learner balance changed or is insufficient. Nothing was processed.');
        for(const typeId of [names.spent_id,names.earned_id]){
          const recorded=(await query('INSERT dbo.Transactions(request_id,credit_amount,transaction_date,ttid,operator_id,status_id) OUTPUT INSERTED.transaction_id AS id VALUES(@requestId,@creditAmount,@date,@typeId,@operatorId,@processedId);',
            {requestId:row.request_id,creditAmount:amount.amount,date,typeId,operatorId,processedId})).recordset;
          if(recorded?.length!==1||!validId(recorded[0].id))throw Error('The credit transaction could not be recorded.');
        }
      }
      const credited=(await query('UPDATE dbo.Volunteers_libraries SET credit_balance=credit_balance+@total OUTPUT INSERTED.vlid AS id WHERE vlid=@vlid AND library_id=@libraryId AND credit_balance>=0 AND credit_balance<=@maximum;',
        {total:amount.total,vlid:amount.volunteerMembershipId,libraryId:context.libraryId,maximum:MAX_INT-amount.total})).recordset;
      if(credited?.length!==1)throw rejection('The Volunteer balance changed or cannot accept more credits. Nothing was processed.');
      const finalized=(await query('UPDATE dbo.Online_sessions SET status_id=@processed OUTPUT INSERTED.session_id AS id WHERE session_id=@sessionId AND status_id=@completed;',
        {processed:processedId,sessionId,completed:completedId})).recordset;
      if(finalized?.length!==1)throw rejection('The session status changed before credit processing. Nothing was saved.');

      await tx.commit();ended=true;
      return {session_id:sessionId,processed:true,present_count:amount.present.length,
        absent_count:decisions.size-amount.present.length,credits_per_learner:amount.amount,
        total_earned:amount.total,transactions_created:amount.present.length*2,status_id:processedId,
        message:'Attendance decisions processed and time credits transferred. Each Present learner was charged and the Volunteer earned matching credits.'};
    }catch(error){
      if(!ended)await tx.rollback().catch(()=>{});
      if([547,2601,2627,1205,1222].includes(error.number))
        throw rejection('Credit processing conflicted with another update. No balances were changed.');
      throw error;
    }
  });
}
function createCreditSettlementService({enabled=process.env.CREDIT_SETTLEMENT_MODE===MODE,commit}={}){
  if(commit!==undefined&&typeof commit!=='function')throw Error('Invalid settlement adapter.');
  return Object.freeze({
    available:enabled===true,
    async process(context,sessionId,body){
      if(!this.available)throw new AccessError('Credit processing is disabled for this checkout.',405);
      return (commit||((ctx,id,b)=>processInReviewedSchema({},ctx,id,b)))(context,sessionId,body);
    },
  });
}
module.exports={MODE,MAX_INT,parseAttendance,assertSessionLinks,calculateSettlement,processInReviewedSchema,createCreditSettlementService};
