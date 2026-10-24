const {test}=require('node:test');const assert=require('node:assert/strict');const {once}=require('node:events');
const {createApp}=require('../backend/app');const {makeLibraryUserAppFixture}=require('../fixtures/library-user-app');const {PASSWORD}=require('../fixtures/write-store');
const revoke=(row)=>Object.assign(row,{revoked_at_utc:'2026-10-24T10:00:00Z',revoked_by_person_id:5,revocation_reason:'Synthetic membership revocation'});
function sessionFixture(){const f=makeLibraryUserAppFixture();f.store.stage='session-mvp-v1';for(const table of ['Volunteers_libraries','Libraryusers_libraries'])for(const row of f.store.state[table])Object.assign(row,{revoked_at_utc:null,revoked_by_person_id:null,revocation_reason:null});return f;}
async function setup(t){
 const f=sessionFixture();const server=createApp({...f,repository:f.identityRepository,sessionSecret:'phase7-revocation-secret-at-least-32-characters',logger:{error(){}}}).listen(0,'127.0.0.1');await once(server,'listening');
 t.after(()=>new Promise(resolve=>{server.closeAllConnections();server.close(resolve);}));const base=`http://127.0.0.1:${server.address().port}`;
 async function client(username){let cookie='',token='';const request=async(route,method='GET',body)=>{
  const r=await fetch(base+route,{method,redirect:'manual',headers:{Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':token},body:body===undefined?undefined:JSON.stringify(body)});if(r.headers.get('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];return r;
 };token=(await(await request('/api/session')).json()).csrfToken;assert.equal((await request('/login','POST',{username,password:PASSWORD})).status,200);token=(await(await request('/api/session')).json()).csrfToken;return{request};}
 return{...f,client};
}
test('revoking one Library User membership denies old endpoints while the other library stays usable',async(t)=>{
 const f=await setup(t),c=await f.client('shared');revoke(f.store.state.Libraryusers_libraries.find(m=>m.llid===1));
 const session=await(await c.request('/api/session')).json();assert.deepEqual(session.user.libraries.map(l=>l.library_id),[2]);
 for(const route of ['services/9','requests/3','credits/1'])assert.equal((await c.request('/api/library-user/'+route)).status,404);
 for(const route of ['dashboard','services','requests','credits','profile','sessions','joined-sessions','transactions'])assert.equal((await c.request('/api/library-user/'+route+'?libraryId=1')).status,403);
 assert.equal((await c.request('/api/library-user/services/10')).status,200);
 assert.equal((await c.request('/api/library-user/requests','POST',{service_id:9,request_reason:'Denied stale membership'})).status,404);
 assert.equal((await c.request('/api/library-user/requests','POST',{service_id:10,request_reason:'Other active library'})).status,201);
 assert.equal(f.store.state.Libraryusers_libraries.find(m=>m.llid===1).credit_balance,0);
});
test('revoked Volunteer cannot offer, decide requests, read services or use wallets at that library',async(t)=>{
 const f=await setup(t),c=await f.client('tutor');revoke(f.store.state.Volunteers_libraries.find(m=>m.vlid===1));
 for(const route of ['services/1','requests/3','credits/1'])assert.equal((await c.request('/api/volunteer/'+route)).status,404);
 assert.equal((await c.request('/api/volunteer/requests/3/approve','POST',{})).status,404);
 assert.equal((await c.request('/api/volunteer/services','POST',{library_id:1,service_name:'No longer eligible',description:'Read only retained history',category_id:1,time_credit:2,note:null})).status,403);
 assert.equal((await c.request('/api/volunteer/services/4')).status,200);
 assert.equal((await c.request('/api/volunteer/requests/5/approve','POST',{})).status,200);
 const user=await f.client('shared');assert.equal((await user.request('/api/library-user/services/9')).status,404);
 assert.equal((await user.request('/api/library-user/requests','POST',{service_id:9,request_reason:'Revoked owner'})).status,404);
});
test('last active membership revocation ends authentication and blocks direct profile/password writes',async(t)=>{
 const f=await setup(t),c=await f.client('shared');for(const m of f.store.state.Libraryusers_libraries.filter(m=>m.luid===10))revoke(m);
 assert.equal((await c.request('/api/library-user/profile')).status,403);assert.equal((await c.request('/api/library-user/dashboard')).status,401);
 const before=structuredClone(f.store.state);
 await assert.rejects(f.libraryUserService.changePassword({personId:10,libraryId:null},{current_password:PASSWORD,password:'ChangedPassword123',confirm_password:'ChangedPassword123'}));
 assert.deepEqual(f.store.state,before);
 const data=await f.identityRepository.loadIdentity(10);assert.equal(data.memberships.length,0);
});
test('Librarian active directories/counts exclude revoked rows; decisions cannot use retained services',async(t)=>{
 const f=await setup(t),c=await f.client('librarian');revoke(f.store.state.Libraryusers_libraries.find(m=>m.llid===1));revoke(f.store.state.Volunteers_libraries.find(m=>m.vlid===1));
 const members=await(await c.request('/api/operator/members')).json();assert(!members.rows.some(m=>m.id===1));
 const dashboard=await(await c.request('/api/operator/dashboard')).json();assert.equal(dashboard.counts.total_members,members.total);
 assert.equal((await c.request('/api/operator/members/2')).status,404);assert.equal((await c.request('/api/operator/services/2/approve','POST',{})).status,404);
 const admin=await f.client('alex');assert.equal((await admin.request('/api/admin/services/1')).status,200);assert.equal((await admin.request('/api/admin/services/3')).status,404);
 assert.equal((await admin.request('/api/admin/users/11','DELETE')).status,404);assert(f.store.state.Services.some(s=>s.service_id===1));
});
test('Admin re-registration allocates a new zero wallet and reserves retained numbers without restoring old Volunteer ownership',async()=>{
 const f=sessionFixture();revoke(f.store.state.Volunteers_libraries.find(m=>m.vlid===1));const old=structuredClone(f.store.state.Volunteers_libraries.find(m=>m.vlid===1));
 const result=await f.adminService.registerExisting({personId:5,libraryId:1},{username:'tutor',email:'tutor@example.invalid',role:'Volunteer',confirmed:true});
 assert.notEqual(result.id,1);assert.notEqual(result.membership_no,old.membership_no);
 assert.deepEqual(f.store.state.Volunteers_libraries.find(m=>m.vlid===1),old);assert.equal(f.store.state.Volunteers_libraries.find(m=>m.vlid===result.id).credit_balance,0);
 // Real SQL fills nullable fields on INSERT; the in-memory fixture needs the same shape.
 Object.assign(f.store.state.Volunteers_libraries.find(m=>m.vlid===result.id),{revoked_at_utc:null,revoked_by_person_id:null,revocation_reason:null});
 await assert.rejects(f.volunteerService.decideRequest({personId:11,libraryId:1},3,'approve',{}),e=>e.status===404);
});
test('revoked requester blocks the owning Volunteer decision even with another active membership elsewhere',async()=>{
 const f=sessionFixture();revoke(f.store.state.Libraryusers_libraries.find(m=>m.llid===1));const before=structuredClone(f.store.state);
 await assert.rejects(f.volunteerService.decideRequest({personId:11,libraryId:1},3,'approve',{}),e=>e.status===409);assert.deepEqual(f.store.state,before);
});
