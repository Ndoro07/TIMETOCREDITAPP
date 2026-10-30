'use strict';
// Phase 8 attendance and time-credit accounting.
//
// READ:  list Completed sessions, preview attendance and planned transfers.
// WRITE: confirm explicit Present/Absent decisions; later transfer credits.
//
// Financial safety rules:
// - SQL Server schema must match the reviewed Phase 8 structure.
// - The Librarian and session must belong to the same registered library.
// - Credit settlement and both transaction records are written atomically.
// - Duplicate settlements are refused or reported as already processed.
// - Nothing about clicking a meeting link automatically means attendance.
//
// The transaction and settlement logic must not be loosened just for UI changes.
const {withConnection}=require('../database/connection');
const {SCHEMA_QUERY}=require('../database/schema');
const {verifyAttendanceStage,scopeSql}=require('../database/stages');
const {SESSION_CTE,REQUIRED_STAGE}=require('./repository');
const {AccessError,validId}=require('../auth/authorization');
const {resolveStatus}=require('../auth/statuses');
const MODE='existing-schema';
const MAX_INT=2147483647;
const fail=(message,status=409)=>{throw new AccessError(message,status);};
const attendedValue=value=>value===1||value===true?true:value===0||value===false?false:null;
// 1. Validate reference data and each submitted attendance decision.
function transactionTypeIds(rows){
  const names=rows.map(row=>({id:row.ttid,name:typeof row.type_name==='string'?row.type_name.trim().toLowerCase():''}));
  if(names.length!==2||names.filter(x=>x.id===1&&x.name==='earned').length!==1||
    names.filter(x=>x.id===2&&x.name==='spent').length!==1)
    fail('Transaction types must be uniquely Earned (ID 1) and Spent (ID 2). No credits were processed.');
  return {earned:1,spent:2};
}
function parseDecisions(body,participants){
  if(!body||typeof body!=='object'||Array.isArray(body)||
    Object.keys(body).length!==1||!Array.isArray(body.decisions)||
    body.decisions.length!==participants.length)fail('Confirm Present or Absent for every linked learner.',400);
  const selected=new Map();
  for(const row of body.decisions){
    if(!row||typeof row!=='object'||Array.isArray(row)||
       Object.keys(row).length!==2||!validId(row.participant_id)||
       typeof row.attended!=='boolean'||selected.has(row.participant_id))
       fail('Each learner needs one valid Present or Absent decision.',400);
    selected.set(row.participant_id,row.attended);
  }
  if(selected.size!==participants.length||
     participants.some(p=>!selected.has(p.participant_id)))
    fail('Attendance must match every current participant in the completed session.',409);
  return selected;
}
// 2. Reconstruct verified history; reject incomplete or inconsistent rows.
const storedAttendance=(records,participants)=>{
  const entries=new Map();
  for(const row of records){
    if(!validId(row.attendance_id)||!validId(row.participant_id)||entries.has(row.participant_id)||
       !participants.some(p=>p.participant_id===row.participant_id))
      fail('Stored attendance is inconsistent and needs Librarian review.');
    const attended=attendedValue(row.attended);
    if(attended===null||!validId(row.confirmed_by_operator_id))fail('Attendance status or attribution is invalid.');
    entries.set(row.participant_id,{attendance_id:row.attendance_id,attended,confirmed_by_operator_id:row.confirmed_by_operator_id,confirmed_at_utc:row.confirmed_at_utc});
  }
  return entries;
};
const storedSettlements=(records,participants,attendance)=>{
  const entries=new Map(),transfers=new Set();
  for(const row of records){
    const participant=participants.find(p=>p.participant_id===row.participant_id);
    if(!participant||entries.has(row.participant_id)||attendance.get(row.participant_id)?.attended!==true||
       !validId(row.settlement_id)||!validId(row.attendance_id)||
       row.attendance_id!==attendance.get(row.participant_id)?.attendance_id||
       !validId(row.spent_transaction_id)||!validId(row.earned_transaction_id)||
       row.spent_transaction_id===row.earned_transaction_id||
       row.llid!==participant.llid||row.vlid!==participant.vlid||
       !Number.isSafeInteger(row.credit_amount)||row.credit_amount<=0||
       row.credit_amount!==participant.service_credits||
       !validId(row.operator_id))
       fail('Stored credit settlement is inconsistent. No credits were changed.');
    if(transfers.has(row.spent_transaction_id)||transfers.has(row.earned_transaction_id))
      fail('The same transaction is linked to multiple settlements.');
    transfers.add(row.spent_transaction_id);transfers.add(row.earned_transaction_id);
    entries.set(row.participant_id,row);
  }
  return entries;
};
function validateParticipants(session,rows){
  if(!Array.isArray(rows)||!Number.isInteger(session.linked_requests)||
    rows.length!==session.linked_requests||rows.length<1||rows.length>100)
    fail('Incomplete participant records. This session cannot be processed.');
  const participants=new Set(),requests=new Set();
  for(const p of rows){
    if(!validId(p.participant_id)||!validId(p.request_id)||!validId(p.luid)||
       !validId(p.llid)||!validId(p.vlid)||!validId(p.library_id)||
       p.library_id!==session.library_id||p.service_id!==session.service_id||
       participants.has(p.participant_id)||requests.has(p.request_id))
      fail('Inconsistent participant and library membership records.');
    participants.add(p.participant_id);requests.add(p.request_id);
  }
  return rows;
}
// 3. Build a read-only summary for the Librarian's four-step wizard.
function previewFrom(state){
  const {session,participants,attendance,settlements,types}=state;
  const learners=participants.map(p=>{
    const record=attendance.get(p.participant_id);
    const settled=settlements.has(p.participant_id);
    const validCredits=Number.isSafeInteger(p.service_credits)&&p.service_credits>0;
    return {
      participant_id:p.participant_id,request_id:p.request_id,requester:p.requester,
      attendance:record?(record.attended?'Present':'Absent'):'Not confirmed',
      confirmed:!!record,processed:settled,
      credit_amount:validCredits?p.service_credits:null,
      learner_balance:p.learner_balance,
      enough_credits:validCredits&&Number.isSafeInteger(p.learner_balance)&&p.learner_balance>=p.service_credits,
    };
  });
  const unconfirmed=learners.filter(l=>!l.confirmed).length;
  const present=learners.filter(l=>l.attendance==='Present');
  const absent=learners.filter(l=>l.attendance==='Absent');
  const duplicateLearner=new Set(participants.map(p=>p.llid)).size!==participants.length;
  const amount=participants[0]?.service_credits;
  const creditsValid=Number.isSafeInteger(amount)&&amount>0&&participants.every(p=>p.service_credits===amount);
  const missingBalance=present.some(p=>!p.processed&&(!Number.isSafeInteger(p.learner_balance)||p.learner_balance<p.credit_amount));
  const alreadyPartiallyProcessed=present.some(p=>p.processed)&&present.some(p=>!p.processed);
  const volunteerBalance=participants[0]?.volunteer_balance;
  const consistentVolunteer=participants.every(p=>p.vlid===participants[0].vlid &&
    p.volunteer_balance===volunteerBalance)&&Number.isSafeInteger(volunteerBalance)&&volunteerBalance>=0;
  const potential=creditsValid&&Number.isSafeInteger(amount*present.length)?amount*present.length:null;
  const canProcess=unconfirmed===0&&present.length>0&&!duplicateLearner&&
    creditsValid&&!missingBalance&&!alreadyPartiallyProcessed&&consistentVolunteer&&
    potential!==null&&potential<=MAX_INT-volunteerBalance&&
    present.some(p=>!p.processed)&&types.ready;
  const warnings=[];
  if(unconfirmed)warnings.push('Every learner needs an explicit Present or Absent decision before processing credits.');
  if(duplicateLearner)warnings.push('The same Library User has multiple linked requests. Credit processing is blocked to prevent double-charging a learner.');
  if(!creditsValid)warnings.push('The service credit amount is missing or inconsistent.');
  if(missingBalance)warnings.push('An attendee has insufficient or unknown credits.');
  if(!consistentVolunteer||potential!==null&&potential>MAX_INT-volunteerBalance)warnings.push('The Volunteer library credit balance cannot safely receive this amount.');
  if(alreadyPartiallyProcessed)warnings.push('A partially settled session requires manual financial review.');
  if(!types.ready)warnings.push('Earned and Spent transaction types are missing or ambiguous.');
  if(!present.length&&unconfirmed===0)warnings.push('No learners were marked Present, so no credits will be transferred.');
  if(present.length&&present.every(p=>p.processed))warnings.push('All confirmed attendees have already been processed; no repeat transfer is possible.');
  return {
    available:true,session:{id:session.id,title:session.session_title,date:session.session_date,
      start_time:session.start_time,end_time:session.end_time,platform:session.platform,
      volunteer:session.volunteer,library:session.library_name,status_id:session.status_id,
      status_name:session.status_name,linked_requests:session.linked_requests},
    learners,confirmed:learners.length-unconfirmed,present:present.length,absent:absent.length,
    type_ids:types.ready?{earned:1,spent:2}:null,
    can_confirm_attendance:attendance.size===0&&settlements.size===0,
    can_process_credits:canProcess,volunteer_balance:consistentVolunteer?volunteerBalance:null,
    volunteer_balance_after:consistentVolunteer&&potential!==null&&potential<=MAX_INT-volunteerBalance?volunteerBalance+potential:null,
    credits_per_attendee:creditsValid?amount:null,credits_to_transfer:potential,warnings,
  };
}
// 4. Find only Completed sessions and count recorded attendance/settlements.
const ACCOUNTING_SESSION_PROJECTION=`SELECT a.id,a.session_title,a.service_name,a.volunteer,a.library_name,
  a.session_date,a.start_time,a.end_time,a.platform,a.status_id,a.status_name,a.linked_requests,
  (SELECT COUNT(*) FROM dbo.Session_participants sp
    JOIN dbo.Session_attendance attendance ON attendance.participant_id=sp.PARTICIPANT_ID
    WHERE sp.SESSION_ID=a.id) AS attendance_count,
  (SELECT COUNT(*) FROM dbo.Session_participants sp
    JOIN dbo.Session_attendance attendance ON attendance.participant_id=sp.PARTICIPANT_ID
    WHERE sp.SESSION_ID=a.id AND attendance.attended=1) AS present_count,
  (SELECT COUNT(*) FROM dbo.Session_participants sp
    JOIN dbo.Session_attendance attendance ON attendance.participant_id=sp.PARTICIPANT_ID
    JOIN dbo.Session_credit_settlements settlement ON settlement.attendance_id=attendance.attendance_id
    WHERE sp.SESSION_ID=a.id) AS settlement_count
  FROM authorized a WHERE a.status_id=@completedStatus`;
function processingState(row){
  const attendance=Number(row.attendance_count),present=Number(row.present_count),settled=Number(row.settlement_count),linked=Number(row.linked_requests);
  if(![attendance,present,settled,linked].every(Number.isSafeInteger)||linked<1||attendance<0||present<0||settled<0||
     attendance>linked||present>attendance||settled>present)
    return {credit_processing_status:'Review required',credit_processing_selectable:false};
  if(attendance===linked&&present===0&&settled===0)
    return {credit_processing_status:'No credits due',credit_processing_selectable:false};
  if(attendance===linked&&present>0&&settled===present)
    return {credit_processing_status:'Processed',credit_processing_selectable:false};
  if(attendance===0&&settled===0)
    return {credit_processing_status:'Attendance required',credit_processing_selectable:true};
  if(attendance===linked&&present>0&&settled===0)
    return {credit_processing_status:'Ready to process',credit_processing_selectable:true};
  return {credit_processing_status:'Review required',credit_processing_selectable:false};
}
// 5. Read completed sessions under the same verified schema and library scope.
async function listAccountingSessions({connect=withConnection}={},context,options={}){
  if(context?.role!=='Operator'||!validId(context.personId)||!validId(context.libraryId))
    fail('An assigned Librarian account is required.',403);
  const page=validId(options.page??1),pageSize=validId(options.pageSize??20);
  if(!page||!pageSize||pageSize>100)fail('Invalid pagination or filter value.',400);
  const search=options.search===undefined?'':options.search;
  if(typeof search!=='string'||search.length>100)fail('Invalid search.',400);
  return connect(async(pool,sql)=>{
    const tx=new sql.Transaction(pool);let finished=false;
    tx.on('rollback',()=>{finished=true;});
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
      const lock=await query("DECLARE @result int; EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Shared',@LockOwner='Transaction',@LockTimeout=10000; SELECT @result AS result;");
      if(!Number.isInteger(lock.recordset?.[0]?.result)||lock.recordset[0].result<0)
        fail('Attendance or credit processing is busy. Please retry.');
      verifyAttendanceStage((await query(SCHEMA_QUERY)).recordsets);
      const statuses=(await query('SELECT status_id,status_name FROM dbo.Statuses WITH (HOLDLOCK);')).recordset;
      const completedStatus=resolveStatus(statuses,'completed');
      const parameters={personId:context.personId,libraryId:context.libraryId,role:'Operator',completedStatus,
        search:search.trim(),offset:(page-1)*pageSize,pageSize};
      const filtered=`SELECT * FROM (${ACCOUNTING_SESSION_PROJECTION}) processing
        WHERE (@search='' OR CHARINDEX(@search,CONCAT(session_title,' ',service_name,' ',volunteer,' ',library_name,' ',platform))>0)`;
      const statement=scopeSql(`${SESSION_CTE} SELECT COUNT(*) AS total FROM (${filtered}) eligible;
        ${SESSION_CTE} SELECT * FROM (${filtered}) eligible ORDER BY id DESC OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY;`,REQUIRED_STAGE);
      const result=await query(statement,parameters);
      const total=result.recordsets?.[0]?.[0]?.total,rows=result.recordsets?.[1];
      if(!Number.isSafeInteger(total)||total<0||!Array.isArray(rows))fail('Completed session status could not be verified.');
      const projected=rows.map(row=>({...row,...processingState(row)}));
      await tx.commit();finished=true;
      return {available:true,rows:projected,total,page,pageSize,scope:'verified-credit-processing-sessions'};
    }catch(error){
      if(!finished)await tx.rollback().catch(()=>{});
      throw error;
    }
  });
}
// 6. Shared transaction boundary used by previews AND financial writes.
// Every call revalidates the schema, status, membership and participant links.
async function inAccountingTransaction({connect=withConnection}={},context,sessionId,work){
  if(context?.role!=='Operator'||!validId(context.personId)||!validId(context.libraryId))
    fail('An assigned Librarian account is required.',403);
  if(!validId(sessionId))fail('Choose a valid session.',400);
  return connect(async(pool,sql)=>{
    const tx=new sql.Transaction(pool);let finished=false;
    tx.on('rollback',()=>{finished=true;});
    await tx.begin(sql.ISOLATION_LEVEL.SERIALIZABLE);
    async function query(statement,parameters={}){
      const request=new sql.Request(tx);
      for(const [name,value] of Object.entries(parameters)){
        if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(name))throw Error('Invalid SQL parameter.');
        const type=typeof value==='number'?sql.Int:typeof value==='boolean'?sql.Bit:sql.NVarChar(sql.MAX);
        request.input(name,type,value);
      }
      return request.query(statement);
    }
    try{
      const lock=await query("DECLARE @result int; EXEC @result=sys.sp_getapplock @Resource=N'TIMETOCREDITAPP:admin-writes',@LockMode='Exclusive',@LockOwner='Transaction',@LockTimeout=10000; SELECT @result AS result;");
      if(!Number.isInteger(lock.recordset?.[0]?.result)||lock.recordset[0].result<0)
        fail('Attendance or credit processing is busy. Please retry.');
      verifyAttendanceStage((await query(SCHEMA_QUERY)).recordsets);
      const args={personId:context.personId,libraryId:context.libraryId,role:'Operator',sessionId};
      const sessionQuery=await query(scopeSql(SESSION_CTE+
          ' SELECT id,session_title,session_date,start_time,end_time,platform,volunteer,service_id,library_id,library_name,status_id,status_name,linked_requests FROM authorized WHERE id=@sessionId;',REQUIRED_STAGE),args);
      const operatorQuery=await query('SELECT operator_id FROM dbo.Operators WITH (UPDLOCK,HOLDLOCK) WHERE person_id=@personId AND library_id=@libraryId;',args);
      const participantQuery=await query(scopeSql(SESSION_CTE+
          ' SELECT vl.participant_id,vl.request_id,vl.requester,vl.service_id,vl.library_id,vl.luid,vl.llid,vl.vlid,s.time_credit AS service_credits,lu.credit_balance AS learner_balance,vm.credit_balance AS volunteer_balance'+
          ' FROM valid_links vl JOIN authorized a ON a.id=vl.session_id AND a.library_id=vl.library_id'+
          ' JOIN dbo.Services s ON s.service_id=vl.service_id'+
          ' JOIN dbo.Libraryusers_libraries lu ON lu.llid=vl.llid AND lu.luid=vl.luid AND lu.library_id=vl.library_id'+
          ' JOIN dbo.Volunteers_libraries vm ON vm.vlid=vl.vlid AND vm.library_id=vl.library_id'+
          ' WHERE vl.session_id=@sessionId AND vl.library_id=@libraryId ORDER BY vl.participant_id;',REQUIRED_STAGE),args);
      const sessionRows=sessionQuery.recordset,operators=operatorQuery.recordset;
      if(sessionRows?.length!==1||sessionRows[0].library_id!==context.libraryId)
        fail('Session not found at your library.',404);
      const session=sessionRows[0];
      if(operators?.length!==1||!validId(operators[0].operator_id))
        fail('Librarian assignment is ambiguous. Nothing was changed.',403);
      const statuses=(await query('SELECT status_id,status_name FROM dbo.Statuses WITH (UPDLOCK,HOLDLOCK);')).recordset;
      if(session.status_id!==resolveStatus(statuses,'completed'))
        fail('Attendance and credits require a Completed session.');
      const participants=validateParticipants(session,participantQuery.recordset);
      const stored=(await query(
        'SELECT a.* FROM dbo.Session_attendance a WITH (UPDLOCK,HOLDLOCK) JOIN dbo.Session_participants sp ON sp.PARTICIPANT_ID=a.participant_id WHERE sp.SESSION_ID=@sessionId;',args)).recordset;
      const attendance=storedAttendance(stored,participants);
      const payments=(await query(
        'SELECT x.*,a.participant_id FROM dbo.Session_credit_settlements x WITH (UPDLOCK,HOLDLOCK)'+
        ' JOIN dbo.Session_attendance a ON a.attendance_id=x.attendance_id'+
        ' JOIN dbo.Session_participants sp ON sp.PARTICIPANT_ID=a.participant_id WHERE sp.SESSION_ID=@sessionId;',args)).recordset;
      const settlements=storedSettlements(payments,participants,attendance);
      const typesRows=(await query("SELECT ttid,type_name FROM dbo.Transaction_types WITH (UPDLOCK,HOLDLOCK) WHERE ttid IN(1,2) OR LOWER(LTRIM(RTRIM(type_name))) IN('earned','spent');")).recordset;
      let types={ready:true};
      try{transactionTypeIds(typesRows);}catch{types={ready:false};}
      const state={session,participants,attendance,settlements,operatorId:operators[0].operator_id,types};
      const result=await work({query,sql,state,context,sessionId,statuses,typesRows});
      await tx.commit();finished=true;return result;
    }catch(error){
      if(!finished)await tx.rollback().catch(()=>{});
      if([547,2601,2627,1205,1222].includes(error.number))
        fail('This attendance or credit record changed concurrently. Nothing new was saved.');
      throw error;
    }
  });
}
async function readAccounting(options,ctx,id){
  return inAccountingTransaction(options,ctx,id,async({state})=>previewFrom(state));
}
// 7. Record explicit attendance decisions. This does not deduct credits.
async function confirmAttendance(options,ctx,id,body){
  return inAccountingTransaction(options,ctx,id,async({state,query})=>{
    const decisions=parseDecisions(body,state.participants);
    if(state.settlements.size)fail('Credits have already been processed. Attendance cannot be changed.');
    if(state.attendance.size){
      if(state.attendance.size!==state.participants.length||
         state.participants.some(p=>state.attendance.get(p.participant_id)?.attended!==decisions.get(p.participant_id)))
        fail('Attendance was already confirmed differently. Changes require a separate correction procedure.');
      return {saved:true,already_confirmed:true,message:'Attendance was already recorded with the same decisions.'};
    }
    for(const p of state.participants){
      const stored=await query('INSERT dbo.Session_attendance(participant_id,attended,confirmed_by_operator_id,confirmed_at_utc)'+
        ' OUTPUT INSERTED.attendance_id AS id,INSERTED.participant_id VALUES(@participantId,@attended,@operatorId,SYSUTCDATETIME());',
        {participantId:p.participant_id,attended:decisions.get(p.participant_id),operatorId:state.operatorId});
      if(stored.recordset?.length!==1||!validId(stored.recordset[0].id)||stored.recordset[0].participant_id!==p.participant_id)
        fail('Attendance could not be saved atomically.');
    }
    return {saved:true,already_confirmed:false,recorded:state.participants.length,
      message:'Attendance saved. Present learners may now be considered for credits; no credits were transferred.'};
  });
}
function localDate(now=new Date()){return new Date(now.getTime()+2*3600000).toISOString().slice(0,10);}
// 8. Protected settlement. Deduct from each Present learner, credit the
// Volunteer, insert Earned/Spent history, and link those rows to attendance.
// These actions share one serializable transaction so failures roll back all.
async function processCredits(options,ctx,id,body){
  if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).length!==0)
    fail('Credit amounts cannot be submitted by the browser.',400);
  return inAccountingTransaction(options,ctx,id,async({query,state,statuses,typesRows})=>{
    const {participants,attendance,settlements,operatorId}=state;
    if(attendance.size!==participants.length)
      fail('Confirm Present or Absent for every learner before processing credits.');
    const present=participants.filter(p=>attendance.get(p.participant_id)?.attended===true);
    if(!present.length)return {saved:true,processed:0,total_credits:0,total_spent:0,total_earned:0,transactions:[],message:'No learners were Present. No credits transferred.'};
    if(new Set(participants.map(p=>p.llid)).size!==participants.length)
      fail('The session contains more than one request for a single learner. Credit processing is blocked.');
    if(settlements.size){
      if(settlements.size!==present.length||present.some(p=>!settlements.has(p.participant_id)))
        fail('A partially processed session needs separate Librarian review.');
      const total=present.reduce((n,p)=>n+p.service_credits,0);
      return {saved:true,already_processed:true,processed:present.length,total_credits:total,total_spent:total,total_earned:total,
        transactions:present.map(p=>({learner:p.requester,spent_credits:settlements.get(p.participant_id).credit_amount,earned_credits:settlements.get(p.participant_id).credit_amount})),
        message:'These credits were already processed. No duplicate transactions were recorded.'};
    }
    const {earned,spent}=transactionTypeIds(typesRows);
    const processedStatus=resolveStatus(statuses,'processed');
    const amount=participants[0].service_credits;
    if(!Number.isSafeInteger(amount)||amount<=0||amount>MAX_INT||
       participants.some(p=>p.service_credits!==amount))fail('Service credits must be one positive integer.');
    const total=amount*present.length;
    if(!Number.isSafeInteger(total)||total>MAX_INT)
      fail('This group exceeds the supported credit total.');
    const volunteer=participants[0];
    if(participants.some(p=>p.vlid!==volunteer.vlid||
       p.volunteer_balance!==volunteer.volunteer_balance)||
       !Number.isSafeInteger(volunteer.volunteer_balance)||volunteer.volunteer_balance<0||
       total>MAX_INT-volunteer.volunteer_balance)fail('Volunteer membership cannot safely receive the credits.');
    if(present.some(p=>!Number.isSafeInteger(p.learner_balance)||p.learner_balance<amount))
      fail('At least one attending learner has insufficient credits. No credits were transferred.');
    const date=localDate();
    const transactions=[];
    for(const p of present){
      const result=await query(
        'UPDATE dbo.Libraryusers_libraries SET credit_balance=credit_balance-@amount'+
        ' OUTPUT INSERTED.llid AS id WHERE llid=@llid AND luid=@luid AND library_id=@libraryId AND credit_balance>=@amount;',
        {amount,llid:p.llid,luid:p.luid,libraryId:ctx.libraryId});
      if(result.recordset?.length!==1||result.recordset[0].id!==p.llid)
        fail('The learner balance changed. No credits were transferred.');
    }
    const credited=await query(
      'UPDATE dbo.Volunteers_libraries SET credit_balance=credit_balance+@total OUTPUT INSERTED.vlid AS id'+
      ' WHERE vlid=@vlid AND library_id=@libraryId AND credit_balance>=0 AND credit_balance<=@limit;',
      {total,vlid:volunteer.vlid,libraryId:ctx.libraryId,limit:MAX_INT-total});
    if(credited.recordset?.length!==1||credited.recordset[0].id!==volunteer.vlid)
      fail('The Volunteer balance changed. No credits were transferred.');
    for(const p of present){
      async function insertTransaction(typeId){
        const row=await query('INSERT dbo.Transactions(request_id,credit_amount,transaction_date,ttid,operator_id,status_id)'+
          ' OUTPUT INSERTED.transaction_id AS id VALUES(@requestId,@amount,@date,@ttid,@operatorId,@processedStatus);',
          {requestId:p.request_id,amount,date,ttid:typeId,operatorId,processedStatus});
        if(row.recordset?.length!==1||!validId(row.recordset[0].id))
          fail('The transaction audit row could not be saved.');
        return row.recordset[0].id;
      }
      const spentId=await insertTransaction(spent);
      const earnedId=await insertTransaction(earned);
      const attendanceId=attendance.get(p.participant_id)?.attendance_id;
      if(!validId(attendanceId))fail('Verified attendance identity is missing.');
      const ledger=await query(
        'INSERT dbo.Session_credit_settlements(attendance_id,spent_transaction_id,earned_transaction_id,'+
        'llid,vlid,credit_amount,operator_id,processed_at)'+
        ' OUTPUT INSERTED.settlement_id AS id,INSERTED.attendance_id VALUES(@attendanceId,@spentId,@earnedId,@llid,@vlid,@amount,@operatorId,SYSUTCDATETIME());',
        {attendanceId,spentId,earnedId,llid:p.llid,vlid:p.vlid,amount,operatorId});
      if(ledger.recordset?.length!==1||!validId(ledger.recordset[0].id)||ledger.recordset[0].attendance_id!==attendanceId)
        fail('The settlement ledger could not be saved.');
      transactions.push({learner:p.requester,spent_credits:amount,earned_credits:amount});
    }
    return {saved:true,already_processed:false,processed:present.length,total_credits:total,total_spent:total,total_earned:total,transactions,
      message:'Processed '+total+' credit(s) for '+present.length+' attending learner(s). Absent learners were not charged.'};
  });
}
// 9. Public service boundary. Disabled by default until the reviewed
// deployment explicitly opts in; the route handlers never bypass this gate.
function createSessionAccountingService({enabled=process.env.SESSION_ACCOUNTING_MODE===MODE,connect=withConnection}={}){
  const options={connect};
  return Object.freeze({
    enabled:enabled===true,
    async listSessions(ctx,options){
      if(!enabled)return {available:false,reason:'Attendance and credit settlement are not enabled. Existing session and credit previews remain read-only.',rows:[],total:null};
      return listAccountingSessions({connect},ctx,options);
    },
    async preview(ctx,id){
      if(!enabled)return {available:false,reason:'Attendance and credit settlement are not enabled. Existing session and credit previews remain read-only.'};
      return readAccounting(options,ctx,id);
    },
    async confirmAttendance(ctx,id,body){
      if(!enabled)fail('Attendance confirmation is not enabled.',405);
      return confirmAttendance(options,ctx,id,body);
    },
    async processCredits(ctx,id,body){
      if(!enabled)fail('Credit settlement is not enabled.',405);
      return processCredits(options,ctx,id,body);
    },
  });
}
module.exports={createSessionAccountingService,readAccounting,confirmAttendance,processCredits,
  inAccountingTransaction,validateParticipants,parseDecisions,previewFrom,transactionTypeIds,storedAttendance,
  storedSettlements,localDate,listAccountingSessions,processingState,ACCOUNTING_SESSION_PROJECTION};
