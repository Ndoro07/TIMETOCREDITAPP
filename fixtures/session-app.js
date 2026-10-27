// In-memory SQLite executes the production read CTEs with a narrow dialect adapter.
// This checks join/anti-join semantics, not SQL Server plans, native locks or DDL.
const {DatabaseSync}=require('node:sqlite');
const assert=require('node:assert/strict');
const {makeLibraryUserAppFixture}=require('./library-user-app');
const {stageContract,scopeSql,verifyParticipantFixture}=require('../backend/database/stages');
const {stageReport,stageRecordsets}=require('./schema-stages');
const {createReadQuery}=require('../backend/database/read-query');
const {SCHEMA_QUERY}=require('../backend/database/schema');
const {createSessionRepository}=require('../backend/sessions/repository');
const STAGE='desktop-participants-v1';
const FIXTURE_STAGE='desktop-participants-fixture-v1';
// This adapter is only for isolated SQLite fixtures; production uses detectStage.
const verifyTestFixture=(report)=>{verifyParticipantFixture(report);return STAGE;};
const CLOCK=new Date('2030-01-02T09:30:00Z'); // 11:30 South African time.
function makeSessionAppFixture() {
  const f=makeLibraryUserAppFixture(),state=f.store.state;f.store.stage=STAGE;
  state.Statuses.push({status_id:1,status_name:'Scheduled'},{status_id:2,status_name:'Live'},{status_id:6,status_name:'Completed'},{status_id:7,status_name:'Cancelled'});
  for(const id of [5,6,9])state.Service_requests.find(r=>r.request_id===id).status_id=4;
  state.Service_requests.push({request_id:20,service_id:1,luid:16,status_id:4,request_reason:'Additional planned learner'},
    {request_id:21,service_id:1,luid:10,status_id:4,request_reason:'Eligible unassigned first'},
    {request_id:22,service_id:1,luid:16,status_id:4,request_reason:'Eligible unassigned second'});
  const session=(id,title)=>({session_id:id,session_title:title,session_date:'2030-01-02',start_time:'11:00',end_time:'12:00',platform:'Example Meetings',join_link:`https://meet.example.org/session-${id}`,status_id:1,note:'Recorded session note, not an outcome.'});
  state.Online_sessions.push(session(1,'Group mathematics'),session(2,'Library Two Session'),session(3,'Other learner private'),session(4,'Other Volunteer Session'));
  state.Session_participants=[{participant_id:1,request_id:1,session_id:1},
    {participant_id:2,request_id:20,session_id:1},
    {participant_id:3,request_id:5,session_id:2},
    {participant_id:4,request_id:9,session_id:3},
    {participant_id:5,request_id:6,session_id:4}];
  state.Timeslots=[{slot_id:1,timeslot:'10:00'},{slot_id:2,timeslot:'11:00'},{slot_id:3,timeslot:'12:00'},{slot_id:4,timeslot:'18:00'},
    {slot_id:5,timeslot:'09:30'},{slot_id:6,timeslot:'19:00'},{slot_id:7,timeslot:'not a time'}];
  const observed={report:stageReport(FIXTURE_STAGE),events:[],calls:[],clock:CLOCK};
  function evaluate(sql,parameters,rows=f.store.state) {
    assert(!/\b(INSERT|UPDATE|DELETE|MERGE|ALTER|CREATE|DROP|TRUNCATE)\b/i.test(sql),'Session paths must remain read-only');
    const db=new DatabaseSync(':memory:');
    try {
      db.function('CONCAT',{varargs:true},(...args)=>args.map(a=>a??'').join(''));
      db.function('CHARINDEX',(needle,haystack)=>haystack.toLowerCase().indexOf(needle.toLowerCase())+1);
      const tables=new Map();for(const c of stageContract(FIXTURE_STAGE).columns){if(!tables.has(c.table_name))tables.set(c.table_name,[]);tables.get(c.table_name).push(c);}
      for(const [table,columns] of tables){
        db.exec(`CREATE TABLE "${table}" (${columns.map(c=>`"${c.column_name}" ${c.type_name==='int'?'INTEGER':'TEXT'}`).join(',')});`);
        const insert=db.prepare(`INSERT INTO "${table}" VALUES (${columns.map(()=>'?').join(',')})`);
        for(const row of rows[table]||[])insert.run(...columns.map(c=>row[c.column_name]??row[c.column_name.toLowerCase()]??null));
      }
      const adapted=scopeSql(sql,STAGE).replace(/dbo\./g,'')
        .replace(/TRY_CONVERT\(date,session_date,23\)/g,'date(session_date)')
        .replace(/OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY/g,'LIMIT @pageSize OFFSET @offset');
      return adapted.split(';').filter(s=>s.trim()).map(statement=>{
        const prepared=db.prepare(statement),names=new Set([...statement.matchAll(/@([A-Za-z_][A-Za-z_0-9]*)/g)].map(m=>m[1]));
        const bindings=Object.fromEntries([...names].map(name=>['@'+name,parameters[name]]));
        return prepared.all(bindings).map(row=>({...row}));
      });
    }finally{db.close();}
  }
  class Transaction {
    on(){} async begin(isolation){assert.equal(isolation,4);observed.events.push('begin');}async commit(){observed.events.push('commit');}async rollback(){observed.events.push('rollback');}
  }
  class Request {
    constructor(){this.parameters={};}input(key,_type,value){this.parameters[key]=value;}
    async query(sql){
      if(sql.includes('sp_getapplock'))return{recordsets:[[{result:0}]]};
      if(sql===SCHEMA_QUERY){observed.beforeSchemaRead?.();const r=observed.report;return{recordsets:[r.columns,r.indexes,r.foreignKeys,r.checks,r.triggers,[r.context]]};}
      observed.calls.push({sql,parameters:this.parameters});return{recordsets:evaluate(sql,this.parameters)};
    }
  }
  const query=createReadQuery(async work=>work({}, {Transaction,Request,ISOLATION_LEVEL:{READ_COMMITTED:2,SERIALIZABLE:4},Int:1,NVarChar:()=>2,MAX:1000}),{verifySchema:verifyTestFixture});
  const sessionRepository=createSessionRepository({query,inspect:async()=>structuredClone(observed.report),now:()=>observed.clock,verifySchema:verifyTestFixture});
  for(const key of ['adminRepository','operatorRepository','volunteerRepository','libraryUserRepository'])f[key].sessionList=sessionRepository.list;
  f.volunteerRepository.sessionPlanningOptions=sessionRepository.planningOptions;
  f.volunteerRepository.validateSessionPlan=sessionRepository.validatePlan;
  return {...f,sessionRepository,observed,stageRecordsets,readSessionSql:evaluate};
}
const plan=(extra={})=>({library_id:1,service_id:1,request_ids:[21,22],session_title:'Proposed group lesson',session_date:'2030-01-03',start_slot_id:1,end_slot_id:3,platform:'Example Meetings',join_link:'https://meet.example.org/proposal',note:null,...extra});
module.exports={makeSessionAppFixture,plan,CLOCK};
