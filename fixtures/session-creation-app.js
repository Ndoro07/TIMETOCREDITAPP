// Isolated model: runs the proposed SQL writer core, real eligibility/read CTEs
// via SQLite, and modeled insert/transaction operations. Never opens SQL Server.
const {makeSessionAppFixture}=require('./session-app');
const {scheduleInTransaction}=require('../backend/sessions/proposed-writer');
const {createSessionCreationService}=require('../backend/sessions/creation-service');
function makeSessionCreationAppFixture(){
 const f=makeSessionAppFixture();Object.assign(f.store.state,{Session_schedules:[],Session_request_bindings:[]});
 const creation={events:[],failAt:null,commits:0};let tail=Promise.resolve();
 const commit=(context,body,key)=>{
  const run=tail.then(async()=>{
   const draft=structuredClone(f.store.state);creation.events.push('begin');
   const next=(table,column)=>Math.max(0,...draft[table].map(r=>r[column]))+1;
   const tx={query:async(text,p={})=>{
    if(creation.failAt&&text.includes(creation.failAt))throw Error('Injected fixture failure');
    if(text.includes('FROM dbo.Timeslots'))return [draft.Timeslots];
    if(text.startsWith('WITH candidates'))return f.readSessionSql(text,p,draft);
    if(text.startsWith('SELECT * FROM dbo.Session_schedules'))return [draft.Session_schedules.filter(r=>r.operation_key===p.key).map(r=>({...r,payload_hash:Buffer.from(r.hash,'hex')}))];
    if(text.includes('FULL JOIN'))return [draft.Session_participants.filter(r=>r.session_id===p.sessionId).map(sm=>({...draft.Session_request_bindings.find(b=>b.participant_id===sm.participant_id),participant_request_id:sm.request_id,participant_session_id:sm.session_id}))];
    if(text.includes('AS now_utc'))return [[{now_utc:f.observed.clock.toISOString()}]];
    if(text.startsWith('SELECT os.session_id'))return f.readSessionSql(text.replace(/OPENJSON\(@luids\)/g,'json_each(@luids)').replace(/TRY_CONVERT\(int,\[value\]\)/g,'CAST([value] AS INTEGER)'),p,draft);
    if(text.startsWith('SELECT TOP(1) sm.'))return [draft.Session_participants.filter(r=>JSON.parse(p.ids).includes(r.request_id)).slice(0,1)];
    if(text.startsWith('SELECT TOP(1) ss.'))return [draft.Session_schedules.filter(r=>Date.parse(r.starts_at)<Date.parse(p.ends)&&Date.parse(r.ends_at)>Date.parse(p.starts)&&(r.created_by_person_id===p.personId||draft.Session_request_bindings.some(b=>b.session_id===r.session_id&&b.released_at_utc===null&&JSON.parse(p.luids).includes(b.luid)))).slice(0,1)];
    if(text.includes('FROM dbo.Statuses WHERE'))return [draft.Statuses.filter(r=>r.status_name.trim().toLowerCase()==='scheduled')];
    if(text.startsWith('SELECT CONVERT(nvarchar(max)'))return [[{roundtrip:p.value,bytes:p.value.length}]]; // Native code-page verification is tested separately.
    if(text.startsWith('INSERT dbo.Online_sessions')){const session_id=next('Online_sessions','session_id');draft.Online_sessions.push({...p,session_id});return [[{session_id}]];}
    if(text.startsWith('INSERT dbo.Session_schedules')){draft.Session_schedules.push({session_id:p.sessionId,service_id:p.serviceId,library_id:p.libraryId,vlid:p.vlid,created_by_person_id:p.personId,operation_key:p.key,hash:p.hash,starts_at:p.starts,ends_at:p.ends});return [];}
    if(text.startsWith('INSERT dbo.Session_participants')){const participant_id=next('Session_participants','participant_id');draft.Session_participants.push({participant_id,request_id:p.requestId,session_id:p.sessionId});return [[{participant_id}]];}
    if(text.startsWith('INSERT dbo.Session_request_bindings')){draft.Session_request_bindings.push({participant_id:p.participantId,request_id:p.requestId,service_id:p.serviceId,session_id:p.sessionId,llid:p.llid,luid:p.luid,library_id:p.libraryId,released_at_utc:null});return [];}
    if(text.startsWith('SELECT * FROM dbo.Online_sessions'))return [draft.Online_sessions.filter(r=>r.session_id===p.sessionId)];
    throw Error('Unexpected modeled writer SQL: '+text);
   }};
   try{const result=await scheduleInTransaction(tx,context,body,key);if(creation.failAt==='commit')throw Error('Injected fixture commit failure');Object.assign(f.store.state,draft);creation.events.push('commit');creation.commits++;return result;}
   catch(error){creation.events.push('rollback');throw error;}
  });tail=run.catch(()=>{});return run;
 };
 return {...f,creation,sessionCreationService:createSessionCreationService({commit,capabilities:{sessions:true}})};
}
module.exports={makeSessionCreationAppFixture};
