const {AccessError}=require('../auth/authorization');
const {fields,text,id}=require('../admin/validation');
const fail=message=>{throw new AccessError(message,400);};
// Local civil dates/times are explicitly South African; legacy free text is never guessed.
function civilDate(value) {
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value)||value.startsWith('0000'))return null;
  const date=new Date(value+'T00:00:00Z');
  return Number.isFinite(date.valueOf())&&date.toISOString().slice(0,10)===value?value:null;
}
function minutes(value) {
  if(typeof value!=='string'||/[^\x20-\x7e]/.test(value))return null;
  const match=/^(\d{1,2}):(\d{2})(?::00)?(?: *(AM|PM))?$/i.exec(value.trim());
  if(!match)return null;
  let hour=Number(match[1]);const minute=Number(match[2]);
  if(minute>59)return null;
  if(match[3]){if(hour<1||hour>12)return null;hour=hour%12+(match[3].toUpperCase()==='PM'?12:0);}
  else if(hour>23)return null;
  return hour*60+minute;
}
function timeChoices(rows) {
  const choices=rows.flatMap(row=>{
    const value=minutes(row.timeslot);
    // Timeslots allows 30 characters, but the legacy session time columns allow 15.
    // Existing SQL Server Timeslots remain the authoritative choices.
    // Accept only five-minute clock boundaries from 10:00 through 18:00.
    return value!==null&&value>=600&&value<=1080&&value%5===0&&row.timeslot.length<=15?[{slot_id:row.slot_id,timeslot:row.timeslot,minutes:value}]:[];
  }).sort((a,b)=>a.minutes-b.minutes||a.slot_id-b.slot_id);
  // Legacy rows may contain the same clock time under multiple slot IDs or formats.
  const seen=new Set();
  return choices.filter(choice=>{
    if(seen.has(choice.minutes))return false;
    seen.add(choice.minutes);
    return true;
  });
}
function meetingLink(value) {
  if(typeof value!=='string'||value!==value.trim()||value.length>1050||/[\s\u0000-\u001f\u007f\\]/.test(value))return null;
  try {
    const url=new URL(value);
    // No application fetch/redirect: only an explicit external HTTPS link, with no credentials.
    if(url.protocol!=='https:'||url.username||url.password||!url.hostname.includes('.')||url.hostname.endsWith('.')||url.port&&url.port!=='443')return null;
    if(/^(?:localhost|.*\.localhost|.*\.local|.*\.internal)$/i.test(url.hostname)||/^\[|^\d+\.\d+\.\d+\.\d+$/.test(url.hostname))return null;
    return url.href;
  } catch{return null;}
}
function localToday(now=new Date()){return new Date(now.valueOf()+2*60*60*1000).toISOString().slice(0,10);}
function schedulePlan(body,slots,now=new Date()) {
  fields(body,['library_id','service_id','request_ids','session_title','session_date','start_slot_id','end_slot_id','platform','join_link','note']);
  if(!Array.isArray(body.request_ids)||body.request_ids.length<1||body.request_ids.length>100)fail('Choose between one and 100 approved requests.');
  const requests=body.request_ids.map(id);
  if(new Set(requests).size!==requests.length)fail('Each request may be selected only once.');
  const date=civilDate(body.session_date);
  if(!date||date<localToday(now))fail('Choose a valid session date today or later (South African time).');
  const startId=id(body.start_slot_id),endId=id(body.end_slot_id),choices=timeChoices(slots);
  const start=choices.filter(s=>s.slot_id===startId),end=choices.filter(s=>s.slot_id===endId);
  if(start.length!==1||end.length!==1||end[0].minutes<=start[0].minutes)fail('Choose existing Timeslots between 10:00 and 18:00, with end time after start time.');
  const startsAt=Date.parse(`${date}T${String(Math.floor(start[0].minutes/60)).padStart(2,'0')}:${String(start[0].minutes%60).padStart(2,'0')}:00+02:00`);
  if(startsAt<=now.valueOf())fail('The session start must be in the future (South African time).');
  const link=meetingLink(body.join_link);if(!link)fail('Enter a valid public HTTPS meeting link without credentials.');
  return {library_id:id(body.library_id),service_id:id(body.service_id),request_ids:requests,session_title:text(body,'session_title',150),session_date:date,
    start_time:start[0].timeslot,end_time:end[0].timeslot,platform:text(body,'platform',200),join_link:link,note:text(body,'note',300,{optional:true})};
}
// Preview safeguard only: a linked session may block the selected learner or
// Volunteer even when the session's status is ambiguous. No slot is reserved.
// The eventual writer must recheck all conflicts inside its write transaction.
function checkLinkedSessionConflicts(plan,rows) {
  if(!Array.isArray(rows))throw new AccessError('Existing session availability is incomplete. Nothing was saved.',409);
  const start=minutes(plan.start_time),end=minutes(plan.end_time);
  if(!civilDate(plan.session_date)||start===null||end===null||end<=start)fail('Choose a valid session date and ordered Timeslots.');
  for(const session of rows){
    const date=civilDate(session.session_date),from=minutes(session.start_time),to=minutes(session.end_time);
    if(!date||from===null||to===null||to<=from)throw new AccessError('An existing linked session has an unclear schedule. A safe planning preview is unavailable.',409);
    if(date===plan.session_date&&start<to&&end>from)
      throw new AccessError('The Volunteer or a selected learner has an overlapping linked session. Choose another date or time.',409);
  }
}
// Learners may enter a verified session shortly before it begins, but not
// earlier than this small preparation window and never after its end.
const JOIN_EARLY_MINUTES=10;
function joinTiming(record,now=new Date()){
  const date=civilDate(record.session_date),start=minutes(record.start_time),end=minutes(record.end_time);
  if(!date||start===null||end===null||start<600||end>1080||end<=start)return 'invalid';
  const midnight=Date.parse(date+'T00:00:00+02:00'),current=now.valueOf();
  if(current<midnight+(start-JOIN_EARLY_MINUTES)*60000)return 'upcoming';
  if(current>=midnight+end*60000)return 'ended';
  return 'open';
}
function joinWindow(record,now=new Date()){return joinTiming(record,now)==='open';}
module.exports={civilDate,minutes,timeChoices,meetingLink,localToday,schedulePlan,checkLinkedSessionConflicts,joinWindow,joinTiming,JOIN_EARLY_MINUTES};
