const {test}=require('node:test');const assert=require('node:assert/strict');const {once}=require('node:events');
const {stageReport,stageRecordsets}=require('../fixtures/schema-stages');
const {detectStage,stagePolicy,activeMembership,scopeSql}=require('../backend/database/stages');
const {diagnoseSchema}=require('../backend/database/schema-diagnostics');
const {createReadQuery}=require('../backend/database/read-query');
const {createIdentityRepository}=require('../backend/database/identity');
const {makeLibraryUserAppFixture}=require('../fixtures/library-user-app');
const {createApp}=require('../backend/app');const {PASSWORD}=require('../fixtures/write-store');
const contract=require('../backend/database/contracts/desktop-bridge-v1.json');
const {applyArtifact}=require('../scripts/sql-copy-support');
const stage='desktop-bridge-v1';
test('reviewed desktop snapshot is exactly 19/90/19/28 with five named defaults and no invented objects',()=>{
 const r=stageReport(stage);assert.deepEqual([new Set(r.columns.map(c=>c.table_name)).size,r.columns.length,r.indexes.length,r.foreignKeys.length,r.checks.length,r.triggers.length],[19,90,19,28,0,0]);
 assert.equal(r.columns.filter(c=>c.has_default===1&&typeof c.default_constraint==='string').length,5);
 assert(!r.columns.some(c=>c.table_name==='Session_participants'||(c.table_name==='Online_sessions'&&c.column_name==='request_id')));
 assert.equal(detectStage(r),stage);const d=diagnoseSchema(r);assert.equal(d.accepted,true);assert(Object.values(d.differences).every(rows=>rows.length===0));
 assert.equal(contract.reviewed_export,'2026-10-26T12:30:16.307Z');
});
const changes={
 'extra table':r=>r.columns.push({...r.columns[0],table_name:'Unreviewed'}),
 'missing bridge column':r=>r.columns.splice(r.columns.findIndex(c=>c.table_name==='Sessions_meetings'&&c.column_name==='request_id'),1),
 'wrong bridge type':r=>r.columns.find(c=>c.table_name==='Sessions_meetings'&&c.column_name==='request_id').type_name='bigint',
 'varchar length drift':r=>r.columns.find(c=>c.table_name==='Timeslots'&&c.column_name==='timeslot').max_length=31,
 'identity drift':r=>r.columns.find(c=>c.table_name==='Timeslots'&&c.column_name==='slot_id').is_identity=false,
 'nullable drift':r=>r.columns[0].is_nullable=true,
 'collation drift':r=>r.columns.find(c=>c.type_name==='varchar').collation_name='Other_Collation',
 'default renamed':r=>r.columns.find(c=>c.has_default===1).default_constraint='Unreviewed_Default',
 'default removed':r=>r.columns.find(c=>c.has_default===1).has_default=0,
 'default added':r=>r.columns.find(c=>c.has_default===0).has_default=1,
 'default flag missing':r=>delete r.columns[0].has_default,
 'default name missing':r=>delete r.columns.find(c=>c.has_default===1).default_constraint,
 'extra index':r=>r.indexes.push({...r.indexes[0],index_name:'Other_Index'}),
 'missing index':r=>r.indexes.pop(),
 'index disabled':r=>r.indexes[0].is_disabled=true,
 'index not unique':r=>r.indexes[0].is_unique=false,
 'wrong key ordinal':r=>r.indexes[0].key_ordinal=2,
 'index descending changed':r=>r.indexes[0].is_descending_key=true,
 'wrong FK target':r=>r.foreignKeys.find(f=>f.source_table==='Sessions_meetings').target_column='other',
 'missing bridge FK':r=>r.foreignKeys.splice(r.foreignKeys.findIndex(f=>f.source_table==='Sessions_meetings'),1),
 'untrusted bridge FK':r=>r.foreignKeys.find(f=>f.source_table==='Sessions_meetings').is_not_trusted=true,
 'disabled bridge FK':r=>r.foreignKeys.find(f=>f.source_table==='Sessions_meetings').is_disabled=true,
 'cascading bridge FK':r=>r.foreignKeys.find(f=>f.source_table==='Sessions_meetings').delete_action='CASCADE',
 'unexpected check':r=>r.checks.push({schema_name:'dbo',table_name:'Timeslots',constraint_name:'new_check',parent_column_id:0,is_disabled:false,is_not_trusted:false,definition:'slot_id > 0'}),
 'unexpected trigger':r=>r.triggers.push({schema_name:'dbo',table_name:'Timeslots',trigger_name:'new_trigger',is_disabled:true}),
 'partial revocation migration':r=>r.columns.push({...r.columns[0],table_name:'Libraryusers_libraries',column_name:'revoked_at_utc'}),
 'incomplete visibility':r=>r.context.can_view_definition=0,
};
for(const[name,mutate]of Object.entries(changes))test('desktop contract fails closed: '+name,()=>{const r=stageReport(stage);mutate(r);assert.throws(()=>detectStage(r),e=>e.status===503);});
test('desktop membership policy keeps existing exact-library checks without inventing revocation columns',()=>{
 assert.equal(stagePolicy(stage).membershipRevocation,false);assert(activeMembership({llid:2,library_id:2},stage));
 assert(!activeMembership({llid:2,revoked_at_utc:'unexpected'},stage));
 const sql=scopeSql('SELECT /*state:m*/ AS state FROM Libraryusers_libraries m WHERE m.library_id=@libraryId /*active:m*/;',stage);
 assert(!sql.includes('revoked_'));assert.match(sql,/WHERE m.library_id=@libraryId/);assert.match(sql,/'Active' AS state/);
 assert.throws(()=>stagePolicy('accept-unknown'));
});
test('old migration caller refuses the desktop schema before executing any DDL',async()=>{
 let batches=0;const sql={Request:class{async query(){return{recordsets:stageRecordsets(stage)};}async batch(){batches++;}}};
 await assert.rejects(applyArtifact({},sql,'001-up.sql'),/Wrong migration or schema stage/);assert.equal(batches,0);
});
function guardedIdentity(f){
 const original=f.identityRepository;const events=[],queries=[];let report=stageRecordsets(stage);
 const sql={Int:'int',MAX:'max',NVarChar:()=> 'nvarchar',ISOLATION_LEVEL:{READ_COMMITTED:'read-committed'}};
 sql.Transaction=class{on(){}async begin(){events.push('begin');}async commit(){events.push('commit');}async rollback(){events.push('rollback');}};
 sql.Request=class{constructor(){this.p={};}input(k,_t,v){this.p[k]=v;return this;}async query(text){
  if(text.includes('sp_getapplock'))return{recordsets:[[{result:0}]]};
  if(text.includes('sys.columns'))return{recordsets:report};
  queries.push(text);assert(!text.includes('revoked_'));
  if(text.startsWith('SELECT person_id,password'))return{recordsets:[await original.findByUsername(this.p.username)]};
  if(text.includes('UNION ALL')){const r=await original.loadIdentity(this.p.personId);return{recordsets:[r.persons,r.roles,r.memberships]};}
  throw new Error('Unexpected SQL');
 }};
 return{repository:createIdentityRepository(createReadQuery(async work=>work({},sql))),events,queries,breakSchema(){report[0].pop();}};
}
async function setup(t){
 const f=makeLibraryUserAppFixture();f.store.stage=stage;f.store.state.Sessions_meetings=[];f.store.state.Timeslots=[];
 const g=guardedIdentity(f);const server=createApp({...f,repository:g.repository,sessionSecret:'desktop-stage-regression-at-least-32-characters',logger:{error(){}}}).listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const base=`http://127.0.0.1:${server.address().port}`;
 async function client(username){let cookie='',token='';const request=async(route,method='GET',body,csrf=token)=>{
  const res=await fetch(base+route,{method,redirect:'manual',headers:{Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body)});if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];return res;
 };token=(await(await request('/api/session')).json()).csrfToken;const login=await request('/login','POST',{username,password:PASSWORD});assert.equal(login.status,200);token=(await(await request('/api/session')).json()).csrfToken;return{request,login:await login.json()};}
 return{...f,g,client};
}
for(const[username,role,route]of [['alex','Admin','admin'],['librarian','Operator','operator'],['tutor','Volunteer','volunteer'],['shared','Library User','library-user']])test('guarded desktop '+role+' login/dashboard/CSRF/library isolation',async(t)=>{
 const f=await setup(t),c=await f.client(username);assert.equal(c.login.redirect,'/dashboard/'+route);
 const session=await(await c.request('/api/session')).json();assert.equal(session.user.role,role);assert(!('password'in session.user));
 assert.equal((await c.request('/dashboard/'+route)).status,200);assert.equal((await c.request('/api/'+route+'/dashboard')).status,200);
 assert.equal((await c.request('/api/'+route+'/dashboard?libraryId=3')).status,403);
 assert.equal((await c.request('/api/'+route+'/profile','PUT',{},'invalid')).status,403);
 for(const other of ['admin','operator','volunteer','library-user'].filter(r=>r!==route))assert.equal((await c.request('/api/'+other+'/dashboard')).status,403);
 const sessions=await(await c.request('/api/'+route+'/sessions')).json();assert.equal(sessions.available,false);assert.deepEqual(sessions.rows,[]);
 if(['Volunteer','Library User'].includes(role)){
  const members=role==='Volunteer'?'Volunteers_libraries':'Libraryusers_libraries';const id=role==='Volunteer'?'volunteer_id':'luid';const owner=role==='Volunteer'?11:10;
  f.store.state[members]=f.store.state[members].filter(m=>m[id]!==owner||m.library_id!==1);
  assert.equal((await c.request('/api/'+route+'/dashboard?libraryId=1')).status,403);assert.equal((await c.request('/api/'+route+'/dashboard?libraryId=2')).status,200);
 }
 f.g.breakSchema();assert.equal((await c.request('/api/session')).status,503);assert.equal(f.g.events.at(-1),'rollback');
 assert(Object.values(require('../backend/config/phase7')).every(v=>v===false));
});
test('Admin safe removal retains a zero-balance membership when bridge history has conflicting library scope',async()=>{
 const f=makeLibraryUserAppFixture();f.store.stage=stage;f.store.state.Sessions_meetings=[{sr_id:77,request_id:1,service_id:3,session_id:99}];
 f.store.state.Service_requests=f.store.state.Service_requests.filter(r=>r.luid!==10||r.request_id===1);
 f.store.state.Libraryusers_libraries.find(m=>m.llid===2).credit_balance=0;
 const before=structuredClone(f.store.state);
 await assert.rejects(f.adminService.removeUser({personId:6,libraryId:2},10),e=>e.status===409);assert.deepEqual(f.store.state,before);
});
