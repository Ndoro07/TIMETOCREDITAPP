const {test}=require('node:test');const assert=require('node:assert/strict');const {once}=require('node:events');
const {createApp}=require('../backend/app');const {makeLibraryUserAppFixture}=require('../fixtures/library-user-app');const {PASSWORD}=require('../fixtures/write-store');
async function setup(t){
  const f=makeLibraryUserAppFixture(),server=createApp({...f,repository:f.identityRepository,sessionSecret:'library-user-api-isolated-secret-at-least-32',logger:{error(){}}}).listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise((resolve)=>{server.closeAllConnections();server.close(resolve);}));
  const base=`http://127.0.0.1:${server.address().port}`;
  function client(){let cookie='',token='';return{
    async request(route,method='GET',body,csrf=token){const res=await fetch(base+route,{method,redirect:'manual',headers:{Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body)});if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];return res;},
    async login(username='shared',password=PASSWORD){token=(await(await this.request('/api/session')).json()).csrfToken;const res=await this.request('/login','POST',{username,password});assert.equal(res.status,200);token=(await(await this.request('/api/session')).json()).csrfToken;return res.json();},
    get cookie(){return cookie;},setToken(value){token=value;},
  };}
  return{...f,client};
}
const request=(extra={})=>({service_id:9,request_reason:'Help with digital literacy',...extra});
const personal={first_name:'Updated Reader',last_name:'Example',username:'shared-updated',email:'updated-reader@example.invalid',phone:'0123456789',location_id:1,street:'Main'};
test('Library User login/dashboard show actual registered-library counts, separate balances and unavailable sessions',async(t)=>{
  const f=await setup(t),c=f.client();assert.equal((await c.login()).redirect,'/dashboard/library-user');const user=(await(await c.request('/api/session')).json()).user;assert.equal(user.role,'Library User');assert.equal(user.libraries.length,2);
  const data=await(await c.request('/api/library-user/dashboard')).json();assert.equal(data.counts.available_services,5);assert.equal(data.counts.total_requests,7);assert.equal(data.counts.pending_requests,4);assert.equal(data.counts.approved_requests,1);assert.equal(data.counts.available_sessions,null);assert.equal(data.sessionAvailability.available,false);
  assert.deepEqual(data.balances.map((r)=>[r.membership_no,r.credit_balance]),[['MEM001',0],['MEM002',8]]);
  const selected=await(await c.request('/api/library-user/dashboard?libraryId=2')).json();assert.equal(selected.counts.available_services,2);assert.equal(selected.scope,'selected-library');assert.equal(selected.balances.length,1);
});
test('only Approved services in registered libraries appear; search, category filtering and pagination work',async(t)=>{
  const f=await setup(t),c=f.client(),single=f.client();await c.login();await single.login('existing');
  const rows=(await(await c.request('/api/library-user/services')).json()).rows;assert.deepEqual(rows.map((r)=>r.id),[1,4,5,9,10]);
  for(const id of [2,3,6,8])assert.equal((await c.request('/api/library-user/services/'+id)).status,404);
  assert(!JSON.stringify(rows).includes('Internal service note'));assert(!JSON.stringify(rows).includes('password'));assert(!JSON.stringify(rows).includes('membership_no'));
  const filtered=await(await c.request('/api/library-user/services?search=digital&categoryId=2&pageSize=1')).json();assert.equal(filtered.total,1);assert.equal(filtered.rows[0].id,9);
  const second=await(await c.request('/api/library-user/services?page=2&pageSize=2')).json();assert.equal(second.rows.length,2);assert.equal(second.total,5);
  assert.deepEqual((await(await single.request('/api/library-user/services')).json()).rows.map((r)=>r.id),[4,10]);assert.equal((await single.request('/api/library-user/services/1')).status,404);
  assert.equal((await c.request('/api/library-user/services/9?libraryId=2')).status,404);
});
test('request submission is Pending, prevents duplicates and refreshes owned reads without deducting credits',async(t)=>{
  const f=await setup(t),c=f.client();await c.login();const before=structuredClone(f.store.state);
  const payloads=[request(),request({request_reason:'Another reason'})],results=await Promise.all(payloads.map((body)=>c.request('/api/library-user/requests','POST',body)));assert.deepEqual(results.map((r)=>r.status).sort(),[201,409]);const result=await results.find((r)=>r.status===201).json();
  const created=await(await c.request('/api/library-user/requests/'+result.id)).json();assert.equal(created.record.status_name,'Pending');assert.equal(created.record.request_reason,payloads[results.findIndex((r)=>r.status===201)].request_reason);assert.equal(result.library_id,1);
  assert.equal((await c.request('/api/library-user/requests','POST',request())).status,409);
  assert.equal((await c.request('/api/library-user/requests','POST',request({service_id:1}))).status,409);
  assert.equal((await c.request('/api/library-user/requests','POST',request({service_id:10}))).status,201);
  for(const table of ['Libraryusers_libraries','Volunteers_libraries','Transactions','Services','Online_sessions'])assert.deepEqual(f.store.state[table],before[table]);
});
test('owned requests exclude other people and revoked libraries; Volunteer responses become visible on refresh',async(t)=>{
  const f=await setup(t),c=f.client(),volunteer=f.client();await c.login();await volunteer.login('tutor');
  const data=await(await c.request('/api/library-user/requests')).json();assert.equal(data.total,7);assert(!JSON.stringify(data).includes('Private other-reader reason'));assert(!JSON.stringify(data).includes('Preserve request note'));
  for(const id of [9,10,11])assert.equal((await c.request('/api/library-user/requests/'+id)).status,404);
  assert.equal((await volunteer.request('/api/volunteer/requests/3/approve','POST',{})).status,200);
  assert.equal((await(await c.request('/api/library-user/requests/3')).json()).record.status_name,'Approved');
  f.store.state.Libraryusers_libraries=f.store.state.Libraryusers_libraries.filter((m)=>m.llid!==1);
  assert.equal((await c.request('/api/library-user/requests/3')).status,404);assert.equal((await c.request('/api/library-user/services/9')).status,404);assert.equal((await c.request('/api/library-user/credits/1')).status,404);
  assert.equal((await c.request('/api/library-user/requests?libraryId=1')).status,403);
});
test('roles, sessions, CSRF, forged IDs and invalid inputs cannot bypass membership checks',async(t)=>{
  const f=await setup(t),c=f.client(),anon=f.client();await c.login();const others=[];for(const username of ['alex','librarian','tutor']){const client=f.client();await client.login(username);others.push(client);}
  for(const resource of ['dashboard','services','requests','credits','sessions','joined-sessions','transactions','profile']){
    assert.equal((await anon.request('/api/library-user/'+resource)).status,401);for(const other of others)assert.equal((await other.request('/api/library-user/'+resource)).status,403);
    assert.equal((await c.request('/api/library-user/'+resource+'?libraryId=3')).status,403);
  }
  const before=structuredClone(f.store.state);
  for(const [route,method,body]of [['requests','POST',request()],['profile','PUT',personal],['profile/password','POST',{}]]){
    assert.equal((await c.request('/api/library-user/'+route,method,body,'wrong')).status,403);for(const other of others)assert.equal((await other.request('/api/library-user/'+route,method,body)).status,403);
  }
  for(const body of [request({luid:16}),request({person_id:16}),request({library_id:3}),request({status_id:1}),request({credit_balance:99}),request({request_date:'forged'}),request({request_reason:'x'.repeat(156)}),request({request_reason:' '}),request({service_id:0}),request({service_id:'1;DROP'}),{},[]])assert.equal((await c.request('/api/library-user/requests','POST',body)).status,400);
  for(const id of [2,6,8])assert.equal((await c.request('/api/library-user/requests','POST',request({service_id:id}))).status,404);
  for(const path of ['services?categoryId=0','services?categoryId[]=1','services?status=Pending','requests?categoryId=1','requests?luid=16','requests?pageSize=101','credits?status=Approved','services/not-an-id'])assert.equal((await c.request('/api/library-user/'+path)).status,400);
  assert.equal((await c.request('/api/library-user/services?libraryId=1&libraryId=2')).status,403);assert.deepEqual(f.store.state,before);
});
test('credits are exact, separate and read-only; missing values stay unknown and all unsafe actions fail',async(t)=>{
  const f=await setup(t),c=f.client();await c.login();f.store.state.Libraryusers_libraries.find((m)=>m.llid===2).credit_balance=null;
  const credits=await(await c.request('/api/library-user/credits')).json();assert.deepEqual(credits.rows.map((r)=>r.credit_balance),[0,null]);assert.equal((await c.request('/api/library-user/credits/4')).status,404);assert.equal((await c.request('/api/library-user/credits/3')).status,404);
  const before=structuredClone(f.store.state);
  for(const [route,method]of [['credits/1','PUT'],['requests/3/approve','POST'],['requests/3/reject','POST'],['requests/3','DELETE'],['services','POST'],['services/9','PUT'],['memberships','POST'],['sessions/99/join','POST'],['joined-sessions','POST'],['transactions','POST']])assert.equal((await c.request('/api/library-user/'+route,method,{})).status,405);
  assert.deepEqual(f.store.state,before);
});
test('sessions, attendance and transactions never expose unlinked records or guessed values',async(t)=>{
  const f=await setup(t),c=f.client();await c.login();for(const resource of ['sessions','joined-sessions','transactions']){const result=await(await c.request('/api/library-user/'+resource)).json();assert.equal(result.available,false);assert.deepEqual(result.rows,[]);assert.equal(result.total,null);assert(result.reason);assert.equal((await c.request('/api/library-user/'+resource+'/99')).status,409);assert(!JSON.stringify(result).includes('Private unlinked session'));}
});
test('Library User profile/password follow existing validation and revoke older sessions',async(t)=>{
  const f=await setup(t),a=f.client(),b=f.client();await a.login();await b.login();const cookie=a.cookie;
  for(const extra of [{role:'Admin'},{library_id:3},{membership_no:'HACK'},{credit_balance:99},{person_id:16}])assert.equal((await a.request('/api/library-user/profile','PUT',{...personal,...extra})).status,400);
  assert.equal((await a.request('/api/library-user/profile','PUT',personal)).status,200);const profile=await(await a.request('/api/library-user/profile')).json();assert.equal(profile.username,personal.username);assert.equal(profile.role,'Library User');assert(!('password'in profile));
  assert.equal((await a.request('/api/library-user/profile/password','POST',{current_password:'bad',password:'LibraryUserChanged123',confirm_password:'LibraryUserChanged123'})).status,400);
  const res=await a.request('/api/library-user/profile/password','POST',{current_password:PASSWORD,password:'LibraryUserChanged123',confirm_password:'LibraryUserChanged123'});assert.equal(res.status,200);const body=await res.json();assert(!JSON.stringify(body).includes('$2'));a.setToken(body.csrfToken);assert.notEqual(a.cookie,cookie);assert.equal((await b.request('/api/library-user/profile')).status,401);await f.client().login(personal.username,'LibraryUserChanged123');
});
