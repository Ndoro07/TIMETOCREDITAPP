const {test}=require('node:test'),assert=require('node:assert/strict');const {once}=require('node:events');
const {randomUUID}=require('node:crypto');
const {createApp}=require('../backend/app');const {PASSWORD}=require('../fixtures/write-store');
const {makeSessionCreationAppFixture}=require('../fixtures/session-creation-app');const {plan}=require('../fixtures/session-app');
const {createSessionCreationService}=require('../backend/sessions/creation-service');
async function setup(t,{enabled=true}={}){
 const f=makeSessionCreationAppFixture();const server=createApp({...f,sessionCreationService:enabled?f.sessionCreationService:undefined,repository:f.identityRepository,sessionSecret:'group-session-application-test-secret-over-32',logger:{error(){}}}).listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));
 const base=`http://127.0.0.1:${server.address().port}`;
 function client(){let cookie='',token='';return {
  async request(route,method='GET',body,{key,csrf=token}={}){const response=await fetch(base+route,{method,redirect:'manual',headers:{Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':csrf,...(key?{'Idempotency-Key':key}:{})},body:body===undefined?undefined:JSON.stringify(body)});if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];return response;},
  async login(username){token=(await(await this.request('/api/session')).json()).csrfToken;assert.equal((await this.request('/login','POST',{username,password:PASSWORD})).status,200);token=(await(await this.request('/api/session')).json()).csrfToken;},
 };}return {...f,client};
}
const path='/api/volunteer/sessions';
test('production default stays closed even when environment variables request activation',async t=>{
 const previous=process.env.PHASE7_SESSIONS;process.env.PHASE7_SESSIONS='true';t.after(()=>{if(previous===undefined)delete process.env.PHASE7_SESSIONS;else process.env.PHASE7_SESSIONS=previous;});
 const f=await setup(t,{enabled:false}),c=f.client();await c.login('tutor');const before=structuredClone(f.store.state);
 assert.equal((await(await c.request('/api/volunteer/session-scheduling')).json()).writingEnabled,false);
 assert.equal((await c.request(path,'POST',plan(),{key:randomUUID()})).status,405);assert.deepEqual(f.store.state,before);assert.equal(f.creation.events.length,0);
});
test('HTTP multi-request creation commits one session; owner and selected learners share only authorized views',async t=>{
 const f=await setup(t),c=f.client();await c.login('tutor');const before=structuredClone(f.store.state),key=randomUUID();
 assert.equal((await(await c.request('/api/volunteer/session-scheduling')).json()).writingEnabled,true);
 const response=await c.request(path,'POST',plan(),{key});assert.equal(response.status,201);const created=await response.json(),id=created.session.session_id;
 assert.equal(created.linked_requests,2);assert.equal(created.saved,true);assert.equal(f.store.state.Online_sessions.length,before.Online_sessions.length+1);
 assert.deepEqual(f.store.state.Session_participants.filter(r=>r.session_id===id).map(r=>r.request_id),[21,22]);
 const retry=await c.request(path,'POST',plan({request_ids:[22,21]}),{key});assert.equal(retry.status,200);assert.equal((await retry.json()).session.session_id,id);
 assert.deepEqual((await(await c.request('/api/volunteer/session-scheduling?libraryId=1')).json()).requests,[]);
 assert.equal((await c.request(path,'POST',plan({session_title:'Changed'}),{key})).status,409);
 const owner=(await(await c.request(path+'/'+id)).json()).record;assert.equal(owner.linked_requests,2);
 f.observed.clock=new Date('2030-01-03T09:00:00Z');
 for(const [personId,expected]of [[10,200],[16,200],[13,404]]){
  const username=f.store.state.Persons.find(p=>p.person_id===personId).username;const learner=f.client();await learner.login(username);
  assert.equal((await learner.request('/api/library-user/sessions/'+id)).status,expected);
  const join=await learner.request('/api/library-user/sessions/'+id+'/join');assert.equal(join.status,expected===200?302:404);
  if(expected===200)assert.equal(join.headers.get('location'),plan().join_link);
 }
 assert.deepEqual(f.store.state.Libraryusers_libraries,before.Libraryusers_libraries);assert.deepEqual(f.store.state.Volunteers_libraries,before.Volunteers_libraries);assert.deepEqual(f.store.state.Transactions,before.Transactions);assert.deepEqual(f.store.state.Service_requests,before.Service_requests);
});
test('identity, role, CSRF, body/library and operation-key guards fail before committing',async t=>{
 const f=await setup(t);const anon=f.client();assert.equal((await anon.request(path,'POST',plan(),{key:randomUUID()})).status,401);
 for(const username of ['alex','librarian','shared']){const c=f.client();await c.login(username);assert.equal((await c.request(path,'POST',plan(),{key:randomUUID()})).status,403);}
 const c=f.client();await c.login('tutor');
 for(const [url,body,options,status]of [[path,plan(),{key:randomUUID(),csrf:'invalid'},403],[path,plan({library_id:3}),{key:randomUUID()},403],[path+'?libraryId=2',plan(),{key:randomUUID()},403],[path,plan(),{},400],[path,plan(),{key:'bad'},400],[path,plan({volunteer_id:11}),{key:randomUUID()},400],[path+'?unsafe=1',plan(),{key:randomUUID()},400]])assert.equal((await c.request(url,'POST',body,options)).status,status);
 assert.equal(f.creation.commits,0);
});
for(const failAt of ['INSERT dbo.Online_sessions','INSERT dbo.Session_schedules','INSERT dbo.Session_participants','INSERT dbo.Session_request_bindings','commit'])test('HTTP failure rolls back and same-key retry succeeds after '+failAt,async t=>{
 const f=await setup(t),c=f.client();await c.login('tutor');const before=structuredClone(f.store.state),key=randomUUID();f.creation.failAt=failAt;
 assert.equal((await c.request(path,'POST',plan(),{key})).status,503);assert.deepEqual(f.store.state,before);assert.equal(f.creation.events.at(-1),'rollback');
 f.creation.failAt=null;assert.equal((await c.request(path,'POST',plan(),{key})).status,201);assert.equal(f.store.state.Online_sessions.length,before.Online_sessions.length+1);
});
test('modeled concurrent API operations cannot assign requests twice or overlap the same Volunteer',async t=>{
 for(const sameKey of [true,false]){
  const f=await setup(t),c=f.client();await c.login('tutor');const key=randomUUID(),before=f.store.state.Online_sessions.length;
  const responses=await Promise.all([c.request(path,'POST',plan(),{key}),c.request(path,'POST',plan(),{key:sameKey?key:randomUUID()})]);
  assert.deepEqual(responses.map(r=>r.status).sort(),sameKey?[200,201]:[201,409]);assert.equal(f.store.state.Online_sessions.length,before+1);
 }
 const f=await setup(t),c=f.client();await c.login('tutor');const responses=await Promise.all([c.request(path,'POST',plan({request_ids:[21]}),{key:randomUUID()}),c.request(path,'POST',plan({request_ids:[22]}),{key:randomUUID()})]);assert.deepEqual(responses.map(r=>r.status).sort(),[201,409]);
});
test('changed approval or membership rejects a previously displayed plan',async t=>{
 for(const mutate of [s=>{s.Service_requests.find(r=>r.request_id===21).status_id=5;},s=>{s.Libraryusers_libraries=s.Libraryusers_libraries.filter(m=>m.luid!==16);},s=>{s.Services.find(r=>r.service_id===1).vlid=4;}]){
  const f=await setup(t),c=f.client();await c.login('tutor');assert.equal((await c.request('/api/volunteer/session-scheduling')).status,200);mutate(f.store.state);const before=structuredClone(f.store.state);
  assert.equal((await c.request(path,'POST',plan(),{key:randomUUID()})).status,409);assert.deepEqual(f.store.state,before);
 }
});
test('application service returns only the committed session projection',async()=>{
 const service=createSessionCreationService({capabilities:{sessions:true},commit:async()=>({created:true,replayed:false,session:{session_id:7,session_title:'Group',password:'do not disclose',internal:'private'},linked_requests:2})});
 const result=await service.create({personId:11,role:'Volunteer'},plan(),randomUUID());assert.deepEqual(result.session,{session_id:7,session_title:'Group'});
 assert.equal(createSessionCreationService().available,false);
});
test('different Volunteers cannot schedule overlapping sessions for the same learner in the model',async t=>{
 const f=await setup(t),first=f.client(),second=f.client();await first.login('tutor');await second.login('newvolunteer');
 f.store.state.Service_requests.push({request_id:30,service_id:5,luid:16,status_id:4,request_reason:'Second service'});
 assert.equal((await first.request(path,'POST',plan(),{key:randomUUID()})).status,201);
 const before=structuredClone(f.store.state);
 assert.equal((await second.request(path,'POST',plan({service_id:5,request_ids:[30]}),{key:randomUUID()})).status,409);assert.deepEqual(f.store.state,before);
});
test('HTTP rejects mixed-service requests and invalid schedule inputs atomically',async t=>{
 const f=await setup(t),c=f.client();await c.login('tutor');const before=structuredClone(f.store.state);
 for(const [patch,status]of [[{request_ids:[21,5]},409],[{request_ids:[21,21]},400],[{session_date:'2020-01-01'},400],[{start_slot_id:999},400],[{end_slot_id:1},400],[{join_link:'http://meet.example.org'},400]])assert.equal((await c.request(path,'POST',plan(patch),{key:randomUUID()})).status,status);
 assert.deepEqual(f.store.state,before);
});
test('closed production capability rejects even a supplied commit adapter without calling it',async()=>{
 let called=false;const service=createSessionCreationService({commit:async()=>{called=true;}});
 assert.equal(service.available,false);await assert.rejects(service.create({personId:11,role:'Volunteer'},plan(),randomUUID()),e=>e.status===405);assert.equal(called,false);
});
test('completion and processed status do not authorize automatic or repeated credit posting',async t=>{
 const f=await setup(t),librarian=f.client(),learner=f.client();await librarian.login('librarian');await learner.login('shared');
 f.store.state.Statuses.push({status_id:8,status_name:'Credits Processed'});
 const before=structuredClone(f.store.state);
 for(const status_id of [6,8]){
  f.store.state.Online_sessions.find(s=>s.session_id===1).status_id=status_id;
  assert.equal((await learner.request('/api/library-user/sessions/1/join')).status,409);
  for(let i=0;i<2;i++)assert.equal((await librarian.request('/api/operator/sessions/1/process-credits','POST',{})).status,405);
 }
 for(const table of ['Transactions','Libraryusers_libraries','Volunteers_libraries','Service_requests'])assert.deepEqual(f.store.state[table],before[table]);
 assert.equal(require('../backend/config/phase7').creditPosting,false);
});
