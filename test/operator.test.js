const {test}=require('node:test');
const assert=require('node:assert/strict');
const {once}=require('node:events');
const {createApp}=require('../backend/app');
const {makeOperatorAppFixture}=require('../fixtures/operator-app');
const {PASSWORD}=require('../fixtures/write-store');
async function setup(t,overrides={}){
  const f=makeOperatorAppFixture();
  const server=createApp({...f,...overrides,repository:f.identityRepository,sessionSecret:'operator-test-isolated-secret-at-least-32',logger:{error(){}}}).listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>new Promise((resolve)=>{server.closeAllConnections();server.close(resolve);}));
  const base=`http://127.0.0.1:${server.address().port}`;
  function client(){let cookie='',token='';return{
    async request(route,method='GET',body,csrf=token){const res=await fetch(base+route,{method,redirect:'manual',headers:{Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body)});if(res.headers.get('set-cookie'))cookie=res.headers.get('set-cookie').split(';')[0];return res;},
    async login(username='librarian',password=PASSWORD){token=(await(await this.request('/api/session')).json()).csrfToken;const res=await this.request('/login','POST',{username,password});assert.equal(res.status,200);assert.equal((await res.json()).redirect,username==='alex'?'/dashboard/admin':username==='tutor'?'/dashboard/volunteer':'/dashboard/operator');token=(await(await this.request('/api/session')).json()).csrfToken;},
    setToken(value){token=value;},get cookie(){return cookie;},
  };}
  return{...f,client};
}
const personal={first_name:'Updated',last_name:'Librarian',username:'librarian-updated',email:'updated@example.invalid',phone:'0123456789',location_id:1,street:'Main'};
test('Operators login mapping is preserved and members expose only the local membership slice',async(t)=>{
  const f=await setup(t),a=f.client(),b=f.client();await a.login();await b.login('remote');
  assert.equal((await(await a.request('/api/session')).json()).user.role,'Operator');
  const first=await(await a.request('/api/operator/members')).json();assert.equal(first.total,1);assert.equal(first.rows[0].membership_no,'MEM001');assert.equal(first.rows[0].credit_balance,0);assert.equal(first.rows[0].library_id,1);
  const second=await(await b.request('/api/operator/members/2')).json();assert.equal(second.record.membership_no,'MEM002');assert.equal(second.record.credit_balance,8);assert.equal(second.record.library_id,2);
  assert(!JSON.stringify(first).includes('MEM002'));assert(!JSON.stringify(first).includes('password'));
  assert.equal((await a.request('/api/operator/members/2')).status,404);assert.equal((await b.request('/api/operator/members/1')).status,404);
  assert.equal((await(await a.request('/api/operator/dashboard')).json()).counts.total_members,first.total);
  assert.equal((await(await b.request('/api/operator/dashboard')).json()).counts.total_members,2);
  const filtered=await(await a.request('/api/operator/members?search=missing&pageSize=1')).json();assert.equal(filtered.total,0);
});
test('library authority derives from session; invalid IDs, filters, CSRF and other roles fail closed',async(t)=>{
  const f=await setup(t),a=f.client(),admin=f.client(),anon=f.client();await a.login();await admin.login('alex');
  for(const resource of ['services','requests','members','volunteers','sessions','dashboard','reports','reports.csv','profile']){
    assert.equal((await a.request('/api/operator/'+resource+'?libraryId=2')).status,403);
    assert.equal((await admin.request('/api/operator/'+resource)).status,403);
    assert.equal((await anon.request('/api/operator/'+resource)).status,401);
  }
  for(const path of ['members/0','members/not-a-number','members?page=-1','members?pageSize=101','members?status=Pending','members?search[]=bad'])assert.equal((await a.request('/api/operator/'+path)).status,400);
  assert.equal((await a.request('/api/operator/members?libraryId=1&libraryId=2')).status,403);
  const before=structuredClone(f.store.state);
  assert.equal((await a.request('/api/operator/services/2/approve','POST',{},'wrong')).status,403);
  assert.equal((await a.request('/api/operator/services/2/approve','POST',{library_id:2})).status,400);
  assert.equal((await a.request('/api/operator/profile','PUT',{...personal,person_id:5})).status,400);
  assert.equal((await a.request('/api/operator/services/2/approve','POST',false)).status,400);
  assert.deepEqual(f.store.state,before);
  f.store.state.Operators[0].library_id=null;assert.equal((await a.request('/api/operator/members')).status,403);
});
test('individual records are scoped and read-only features have no mutation endpoints',async(t)=>{
  const f=await setup(t),a=f.client();await a.login();const before=structuredClone(f.store.state);
  for(const path of ['services/3','requests/2','volunteers/2','members/2'])assert.equal((await a.request('/api/operator/'+path)).status,404);
  for(const resource of ['members','volunteers','requests','sessions','users','libraries','cities','locations','categories','transactions','credits'])for(const method of ['POST','PUT','PATCH','DELETE'])assert.equal((await a.request('/api/operator/'+resource+'/1',method,{})).status,405);
  assert.equal((await a.request('/api/operator/services','POST',{})).status,405);
  assert.deepEqual(f.store.state,before);
});
test('credit-processing session mode uses authenticated Librarian scope and rejects malformed use',async(t)=>{
  const calls=[];
  const accounting={enabled:true,async listSessions(context,options){calls.push({context,options});return{available:true,rows:[{id:9,credit_processing_status:'Attendance required'}],total:1,page:1,pageSize:10};},
    async preview(){},async confirmAttendance(){},async processCredits(){}};
  const f=await setup(t,{sessionAccountingService:accounting}),librarian=f.client(),admin=f.client();
  await librarian.login();await admin.login('alex');
  const response=await librarian.request('/api/operator/sessions?creditProcessing=true&pageSize=10&search=Class');
  assert.equal(response.status,200);assert.equal((await response.json()).rows[0].credit_processing_status,'Attendance required');
  assert.deepEqual(calls,[{context:{personId:12,libraryId:1,role:'Operator'},options:{search:'Class',page:1,pageSize:10}}]);
  assert.equal((await librarian.request('/api/operator/members?creditProcessing=true')).status,400);
  assert.equal((await librarian.request('/api/operator/sessions?creditProcessing=false')).status,400);
  assert.equal((await librarian.request('/api/operator/sessions?creditProcessing=true&libraryId=2')).status,403);
  assert.equal((await admin.request('/api/operator/sessions?creditProcessing=true')).status,403);
  assert.equal(calls.length,1);
});
test('pending service decisions refresh counts, preserve notes/credits, and cannot alter decided or remote services',async(t)=>{
  const f=await setup(t),a=f.client();await a.login();const before=structuredClone(f.store.state);
  assert.equal((await a.request('/api/operator/services/3/approve','POST',{})).status,404);
  assert.equal((await a.request('/api/operator/services/1/reject','POST',{})).status,409);
  assert.equal((await a.request('/api/operator/services/2/approve','POST',{})).status,200);
  const after=f.store.state.Services.find((s)=>s.service_id===2);assert.deepEqual(after,{...before.Services.find((s)=>s.service_id===2),status_id:4});
  assert.deepEqual(f.store.state.Transactions,before.Transactions);assert.deepEqual(f.store.state.Libraryusers_libraries,before.Libraryusers_libraries);
  const counts=(await(await a.request('/api/operator/dashboard')).json()).counts;assert.equal(counts.approved_services,2);assert.equal(counts.pending_services,0);
  assert.equal((await a.request('/api/operator/services/2/reject','POST',{})).status,409);
  assert.equal(f.store.state.Services.find((s)=>s.service_id===3).status_id,3);
});
test('password changes rotate cookies/CSRF and invalidate older sessions; own profile editing works',async(t)=>{
  const f=await setup(t),a=f.client(),b=f.client();await a.login();await b.login();const cookie=a.cookie;
  assert.equal((await a.request('/api/operator/profile','PUT',personal)).status,200);
  const profile=await(await a.request('/api/operator/profile')).json();assert.equal(profile.username,personal.username);assert.equal(profile.role,'Operator');assert(!('password'in profile));
  assert.equal((await a.request('/api/operator/profile/password','POST',{current_password:'bad',password:'ChangedPassword123',confirm_password:'ChangedPassword123'})).status,400);
  const res=await a.request('/api/operator/profile/password','POST',{current_password:PASSWORD,password:'ChangedPassword123',confirm_password:'ChangedPassword123'});assert.equal(res.status,200);const result=await res.json();assert(!JSON.stringify(result).includes('$2'));assert.notEqual(a.cookie,cookie);a.setToken(result.csrfToken);
  assert.equal((await a.request('/api/operator/profile')).status,200);assert.equal((await b.request('/api/operator/profile')).status,401);
  const fresh=f.client();await fresh.login(personal.username,'ChangedPassword123');
});
test('unlinked sessions never expose records, allow mutations or produce fake outcomes in reports',async(t)=>{
  const f=await setup(t),a=f.client();await a.login();
  const res=await(await a.request('/api/operator/sessions?search=Private&status=Completed')).json();assert.equal(res.available,false);assert.deepEqual(res.rows,[]);assert.equal(res.total,null);assert.match(res.reason,/unavailable until sessions can be linked/);
  assert.equal((await a.request('/api/operator/sessions/99')).status,409);
  const csv=await(await a.request('/api/operator/reports.csv')).text();assert(!csv.includes('Private'));assert(!csv.includes('Completed'));assert.match(csv,/unavailable until sessions can be linked/);
  assert.equal((await a.request('/api/admin/dashboard')).status,403);
});

test('Admin role reports display Librarian while preserving the internal Operator role',async(t)=>{
  const f=await setup(t),a=f.client();await a.login('alex');
  const csv=await(await a.request('/api/admin/reports.csv')).text();assert.match(csv, /"usersByRole","Librarian"/);assert(!csv.includes('"Operator"'));
  const users=await(await a.request('/api/admin/users?role=Operator')).json();assert.equal(users.rows[0].role,'Operator');
});
