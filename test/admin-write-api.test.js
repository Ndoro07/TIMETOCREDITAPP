const{test}=require('node:test');const assert=require('node:assert/strict');const{once}=require('node:events');
const{createApp}=require('../backend/app');const{makeAdminAppFixture}=require('../fixtures/admin-app');const{PASSWORD}=require('../fixtures/write-store');
async function setup(t){
 const data=makeAdminAppFixture();const server=createApp({repository:data.identityRepository,adminRepository:data.adminRepository,adminService:data.adminService,sessionSecret:'write-api-isolated-secret-more-than-32',logger:{error(){}}}).listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>new Promise((resolve)=>{server.closeAllConnections();server.close(resolve);}));
 const base=`http://127.0.0.1:${server.address().port}`;
 function client(){let cookie='',token='';return{
 async request(path,method='GET',body,csrf=token){const response=await fetch(base+path,{method,redirect:'manual',headers:{Cookie:cookie,'Content-Type':'application/json','X-CSRF-Token':csrf},body:body===undefined?undefined:JSON.stringify(body)});if(response.headers.get('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];return response;},
 async login(username='alex',password=PASSWORD){token=(await(await this.request('/api/session')).json()).csrfToken;const res=await this.request('/login','POST',{username,password});assert.equal(res.status,200);token=(await(await this.request('/api/session')).json()).csrfToken;},
 async refresh(){const response=await this.request('/api/session');const json=await response.json();if(response.ok)token=json.csrfToken;return response;},
 get cookie(){return cookie;},setToken(value){token=value;},
 };}
 return{...data,client};
}
const personal=(username)=>({first_name:'New',last_name:'Member',username,email:username+'@example.invalid',phone:'0123456789',location_id:1,street:'Main'});
test('authorized user CRUD and registration work through real session/CSRF routes',async(t)=>{
 const f=await setup(t),c=f.client();await c.login();
 const create=await c.request('/api/admin/users','POST',{...personal('api-member'),role:'Library User',password:'CreatedPassword123',confirm_password:'CreatedPassword123'});assert.equal(create.status,201);const created=await create.json();assert.match(created.membership_no,/MEM\d{3}/);
 assert.equal((await c.request('/api/admin/users/'+created.person_id)).status,200);
 assert.equal((await c.request('/api/admin/users/'+created.person_id,'PUT',personal('api-edited'))).status,200);
 assert.equal((await c.request('/api/admin/users/'+created.person_id,'DELETE')).status,200);assert(f.store.state.Persons.some((p)=>p.person_id===created.person_id));
 assert.equal((await c.request('/api/admin/users/register','POST',{username:'existing',email:'existing@example.invalid',role:'Library User',confirmed:true})).status,201);
 assert.equal((await c.request('/api/admin/users/register','POST',{username:'existing',email:'existing@example.invalid',role:'Library User',confirmed:true})).status,409);
});
test('all write endpoints enforce CSRF and role restrictions without mutating fixtures',async(t)=>{
 const f=await setup(t),admin=f.client(),volunteer=f.client();await admin.login();await volunteer.login('tutor');const before=structuredClone(f.store.state);
 for(const[route,method]of[['users','POST'],['users/register','POST'],['users/11','PUT'],['users/11','DELETE'],['library','PUT'],['cities','POST'],['cities/2','DELETE'],['locations','POST'],['categories','POST'],['profile','PUT'],['profile/password','POST']]){
  assert.equal((await admin.request('/api/admin/'+route,method,{},'wrong')).status,403);
  assert.equal((await volunteer.request('/api/admin/'+route,method,{})).status,403);
 }assert.deepEqual(f.store.state,before);
});
test('cross-library and other-Admin edits are denied; body and URL authority claims cannot override session',async(t)=>{
 const f=await setup(t),c=f.client();await c.login();const before=structuredClone(f.store.state);
 assert.equal((await c.request('/api/admin/users/13','PUT',personal('changed'))).status,404);
 assert.equal((await c.request('/api/admin/users/6','PUT',personal('changed'))).status,404);
 assert.equal((await c.request('/api/admin/users/13','DELETE')).status,404);
 assert.equal((await c.request('/api/admin/library?libraryId=2','PUT',{})).status,403);
 assert.equal((await c.request('/api/admin/profile','PUT',{...personal('changed'),person_id:6})).status,400);
 assert.equal((await c.request('/api/admin/library','PUT',{library_id:2})).status,400);
 assert.equal((await c.request('/api/admin/users/10','PUT',personal('shared'))).status,409);
 assert.deepEqual(f.store.state,before);
});
test('shared reference CRUD and assigned-library/profile edits refresh subsequent reads',async(t)=>{
 const f=await setup(t),c=f.client();await c.login();
 for(const[resource,body]of[['cities',{city_name:'API City'}],['locations',{location_name:'API Location',city_id:1}],['categories',{category_name:'API Category',description:'Detail'}]]){
  const response=await c.request('/api/admin/'+resource,'POST',body);assert.equal(response.status,201);const{id}=await response.json();
  assert.equal((await c.request(`/api/admin/${resource}/${id}`)).status,200);
  assert.equal((await c.request(`/api/admin/${resource}/${id}`,'PUT',body)).status,200);
  assert.equal((await c.request(`/api/admin/${resource}/${id}`,'DELETE')).status,200);
 }
 assert.equal((await c.request('/api/admin/categories/1','DELETE')).status,409);
 assert.equal((await c.request('/api/admin/library','PUT',{library_name:'Updated Library',contact_no:'0123456789',email:'new@example.invalid',street:'Main',location_id:1})).status,200);
 assert.equal((await(await c.request('/api/admin/library')).json()).library_name,'Updated Library');
 assert.equal((await c.request('/api/admin/profile','PUT',personal('alexupdated'))).status,200);
 assert.equal((await(await c.request('/api/admin/profile')).json()).username,'alexupdated');
});
test('password change rotates session/CSRF and revokes other sessions without exposing password hashes',async(t)=>{
 const f=await setup(t),first=f.client(),second=f.client();await first.login();await second.login();const cookie=first.cookie;
 const response=await first.request('/api/admin/profile/password','POST',{current_password:PASSWORD,password:'ChangedPassword123',confirm_password:'ChangedPassword123'});assert.equal(response.status,200);const body=await response.json();assert(body.csrfToken);assert(!JSON.stringify(body).includes('$2'));first.setToken(body.csrfToken);assert.notEqual(first.cookie,cookie);
 assert.equal((await first.request('/api/admin/profile')).status,200);assert.equal((await second.request('/api/admin/profile')).status,401);
 const next=f.client();await next.login('alex','ChangedPassword123');assert.equal((await next.request('/api/admin/profile')).status,200);
});
