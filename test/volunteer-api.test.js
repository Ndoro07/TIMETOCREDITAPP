const {test}=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {createApp}=require('../backend/app');
const {makeVolunteerAppFixture}=require('../fixtures/volunteer-app');
const {PASSWORD}=require('../fixtures/write-store');
async function setup(t){
  const f=makeVolunteerAppFixture(),server=createApp({...f,repository:f.identityRepository,sessionSecret:'volunteer-api-isolated-secret-at-least-32',logger:{error(){}}}).listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>new Promise((resolve)=>{server.closeAllConnections();server.close(resolve);}));const base=`http://127.0.0.1:${server.address().port}`;
  function client(){let cookie='',token='';return{
    async request(route,method='GET',body,csrf=token){const res=await fetch(base+route,{method,redirect:'manual',headers:{Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body)});if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];return res;},
    async login(username='tutor',password=PASSWORD){token=(await(await this.request('/api/session')).json()).csrfToken;const res=await this.request('/login','POST',{username,password});assert.equal(res.status,200);token=(await(await this.request('/api/session')).json()).csrfToken;return res.json();},
    get cookie(){return cookie;},setToken(value){token=value;},
  };}
  return{...f,client};
}
const offering=(extra={})=>({library_id:2,service_name:'API educational service',description:'New educational support',category_id:1,time_credit:2,note:'API note',...extra});
const personal={first_name:'Updated',last_name:'Volunteer',username:'tutor-updated',email:'updated@example.invalid',phone:'0123456789',location_id:1,street:'Main'};
test('Volunteer login, dashboard, library filters, own services and separate credit balances work',async(t)=>{
  const f=await setup(t),c=f.client();assert.equal((await c.login()).redirect,'/dashboard/volunteer');
  const session=await(await c.request('/api/session')).json();assert.equal(session.user.role,'Volunteer');assert.equal(session.user.libraries.length,2);
  const dashboard=await(await c.request('/api/volunteer/dashboard')).json();assert.equal(dashboard.counts.total_services,4);assert.equal(dashboard.counts.requests_received,5);assert.equal(dashboard.scope,'all-registered-libraries');
  const second=await(await c.request('/api/volunteer/dashboard?libraryId=2')).json();assert.equal(second.counts.total_services,1);assert.equal(second.scope,'selected-library');
  const credits=await(await c.request('/api/volunteer/credits')).json();assert.deepEqual(credits.rows.map((r)=>[r.membership_no,r.credit_balance]),[['MEM004',0],['MEM006',12]]);
  assert.equal((await c.request('/api/volunteer/credits/2')).status,404);assert.equal((await c.request('/api/volunteer/services/3')).status,404);assert.equal((await c.request('/api/volunteer/services/5')).status,404);
  assert.equal((await c.request('/api/volunteer/services/4?libraryId=1')).status,404);
  const mine=await(await c.request('/api/volunteer/services?status=Rejected')).json();assert.equal(mine.total,1);assert.equal(mine.rows[0].id,6);
  assert(!JSON.stringify(credits).includes('password'));
});
test('offering is session-owned and Pending, with retry prevention and strict input validation',async(t)=>{
  const f=await setup(t),c=f.client();await c.login();
  const result=await c.request('/api/volunteer/services','POST',offering());assert.equal(result.status,201);const {id}=await result.json();assert.equal(f.store.state.Services.find((s)=>s.service_id===id).vlid,3);assert.equal(f.store.state.Services.find((s)=>s.service_id===id).status_id,40);
  assert.equal((await c.request('/api/volunteer/services','POST',offering())).status,409);
  for(const body of [offering({time_credit:0}),offering({time_credit:1.2}),offering({time_credit:'2'}),offering({time_credit:2147483648}),offering({service_name:'x'.repeat(101)}),offering({description:'x'.repeat(301)}),offering({note:'x'.repeat(151)}),offering({category_id:999}),offering({status_id:1}),offering({vlid:2}),offering({person_id:14}),offering({volunteer_id:14}),{},[]])assert.equal((await c.request('/api/volunteer/services','POST',body)).status,400);
  assert.equal((await c.request('/api/volunteer/services','POST',offering({library_id:3}))).status,403);
});
test('all protected Volunteer reads/writes deny anonymous/other roles and missing CSRF',async(t)=>{
  const f=await setup(t),c=f.client(),other=f.client(),anon=f.client();await c.login();await other.login('librarian');
  for(const route of ['dashboard','services','requests','credits','sessions','session-scheduling','transactions','profile']){
    assert.equal((await c.request('/api/volunteer/'+route+'?libraryId=3')).status,403);
    assert.equal((await anon.request('/api/volunteer/'+route)).status,401);
    assert.equal((await other.request('/api/volunteer/'+route)).status,403);
  }
  const before=structuredClone(f.store.state);
  for(const [route,method,body] of [['services','POST',offering()],['requests/3/approve','POST',{}],['requests/5/reject','POST',{}],['profile','PUT',personal],['profile/password','POST',{}]]){
    assert.equal((await c.request('/api/volunteer/'+route,method,body,'wrong')).status,403);
    assert.equal((await other.request('/api/volunteer/'+route,method,body)).status,403);
  }
  assert.deepEqual(f.store.state,before);
});
test('eligible owned requests can be approved/rejected once, without transferring any time credits',async(t)=>{
  const f=await setup(t),c=f.client();await c.login();const before=structuredClone(f.store.state);
  const list=await(await c.request('/api/volunteer/requests')).json();assert(!list.rows.some((r)=>[2,4,6].includes(r.id)));assert.equal(list.rows.find((r)=>r.id===7).can_decide,false);
  for(const id of [2,6])assert.equal((await c.request('/api/volunteer/requests/'+id)).status,404);
  assert.equal((await c.request('/api/volunteer/requests/4')).status,404);
  assert.equal((await c.request('/api/volunteer/requests/4/approve','POST',{})).status,409);
  assert.equal((await c.request('/api/volunteer/requests/7/approve','POST',{})).status,409);
  assert.equal((await c.request('/api/volunteer/requests/6/approve','POST',{})).status,404);
  assert.equal((await c.request('/api/volunteer/requests/3/approve','POST',{library_id:2})).status,400);
  const decisions=await Promise.all(['approve','reject'].map((decision)=>c.request('/api/volunteer/requests/3/'+decision,'POST',{})));assert.deepEqual(decisions.map((r)=>r.status).sort(),[200,409]);
  assert.equal((await c.request('/api/volunteer/requests/5/reject','POST',{})).status,200);
  for(const table of ['Volunteers_libraries','Libraryusers_libraries','Transactions','Services','Online_sessions'])assert.deepEqual(f.store.state[table],before[table]);
  const counts=(await(await c.request('/api/volunteer/dashboard')).json()).counts;assert.equal(counts.pending_requests,1);
});
test('unsupported mutations, bad filters and ownership claims are rejected',async(t)=>{
  const f=await setup(t),c=f.client();await c.login();const before=structuredClone(f.store.state);
  for(const [route,method]of [['services/1','PUT'],['services/1','DELETE'],['services/1/approve','POST'],['services/2/reject','POST'],['requests/3','DELETE'],['credits/1','PUT'],['transactions','POST'],['sessions','POST'],['sessions/99','DELETE'],['memberships','POST'],['categories/1','PUT']])assert.equal((await c.request('/api/volunteer/'+route,method,{})).status,405);
  for(const route of ['services/0','services/not-an-id','services?pageSize=101','services?search[]=x','services?personId=14','credits?status=Approved'])assert.equal((await c.request('/api/volunteer/'+route)).status,400);
  assert.equal((await c.request('/api/volunteer/services?libraryId=1&libraryId=2')).status,403);
  assert.equal((await c.request('/api/volunteer/profile','PUT',{...personal,role:'Admin'})).status,400);
  assert.equal((await c.request('/api/volunteer/profile','PUT',{...personal,credit_balance:50})).status,400);
  assert.deepEqual(f.store.state,before);
});
test('unlinked sessions and unverified personal transactions fail closed with no invented data',async(t)=>{
  const f=await setup(t),c=f.client();await c.login();
  for(const resource of ['sessions','session-scheduling','transactions']){
    const result=await(await c.request('/api/volunteer/'+resource)).json();assert.equal(result.available,false);assert.deepEqual(result.rows,[]);assert.equal(result.total,null);assert(result.reason);
    assert.equal((await c.request('/api/volunteer/'+resource+'/99')).status,409);
    assert(!JSON.stringify(result).includes('Private unlinked session'));
  }
});
test('own profile/password reuse session rotation and revoke other sessions',async(t)=>{
  const f=await setup(t),a=f.client(),b=f.client();await a.login();await b.login();const cookie=a.cookie;
  assert.equal((await a.request('/api/volunteer/profile','PUT',personal)).status,200);
  const profile=await(await a.request('/api/volunteer/profile')).json();assert.equal(profile.username,personal.username);assert.equal(profile.role,'Volunteer');assert(!('password'in profile));
  assert.equal((await a.request('/api/volunteer/profile/password','POST',{current_password:'bad',password:'UpdatedVolunteer123',confirm_password:'UpdatedVolunteer123'})).status,400);
  const res=await a.request('/api/volunteer/profile/password','POST',{current_password:PASSWORD,password:'UpdatedVolunteer123',confirm_password:'UpdatedVolunteer123'});assert.equal(res.status,200);const body=await res.json();a.setToken(body.csrfToken);assert.notEqual(a.cookie,cookie);assert(!JSON.stringify(body).includes('$2'));
  assert.equal((await a.request('/api/volunteer/profile')).status,200);assert.equal((await b.request('/api/volunteer/profile')).status,401);
  await f.client().login(personal.username,'UpdatedVolunteer123');
});
test('membership revocation and Librarian request boundaries remain enforced',async(t)=>{
  const f=await setup(t),c=f.client(),l=f.client();await c.login();await l.login('librarian');
  assert.equal((await l.request('/api/operator/requests/3/approve','POST',{})).status,405);
  f.store.state.Volunteers_libraries=f.store.state.Volunteers_libraries.filter((m)=>m.volunteer_id!==11);
  assert.equal((await c.request('/api/volunteer/services')).status,403);
});
