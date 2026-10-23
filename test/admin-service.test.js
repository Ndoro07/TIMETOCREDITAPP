const {test}=require('node:test');
const assert=require('node:assert/strict');
const bcrypt=require('bcryptjs');
const {createAdminService,allocateNumber}=require('../backend/admin/service');
const {makeWriteStore,PASSWORD}=require('../fixtures/write-store');
const context={personId:5,libraryId:1};
const personal=(name='newmember')=>({first_name:'New',last_name:'Member',username:name,email:`${name}@example.invalid`,phone:'0123456789',location_id:1,street:'Main'});
const user=(role='Library User',name='newmember')=>({...personal(name),role,password:'NewPassword1234',confirm_password:'NewPassword1234'});
const setup=()=>{const store=makeWriteStore();return{store,service:createAdminService(store)};};
for(const role of ['Library User','Volunteer','Operator'])test(`new ${role}: transactional person/role/membership creation with hashed password`,async()=>{
 const{store,service}=setup();const result=await service.createUser(context,user(role));const person=store.state.Persons.find((p)=>p.person_id===result.person_id);
 assert.equal(person.role,role);assert(await bcrypt.compare('NewPassword1234',person.password));assert.notEqual(person.password,'NewPassword1234');
 if(role!=='Operator'){assert.match(result.membership_no,/^MEM\d{3}$/);const table=role==='Volunteer'?'Volunteers_libraries':'Libraryusers_libraries';const member=store.state[table].find((m)=>m.membership_no===result.membership_no);assert.equal(member.library_id,1);assert.equal(member.credit_balance,0);}else assert(store.state.Operators.some((o)=>o.person_id===person.person_id&&o.library_id===1));
 assert.deepEqual(store.events,['begin','commit']);
});
test('new user rollback preserves all state if a later membership insert fails',async()=>{
 const{store,service}=setup();const before=structuredClone(store.state);store.failInsert('Libraryusers_libraries');await assert.rejects(service.createUser(context,user()),/Injected/);assert.deepEqual(store.state,before);assert.deepEqual(store.events,['begin','rollback']);
});
test('concurrent registrations allocate distinct membership numbers and reject duplicate username',async()=>{
 const{store,service}=setup();const results=await Promise.all([service.createUser(context,user('Library User','first')),service.createUser(context,user('Volunteer','second'))]);
 assert.notEqual(results[0].membership_no,results[1].membership_no);
 const duplicate=await Promise.allSettled([service.createUser(context,user('Volunteer','collision')),service.createUser(context,user('Volunteer','COLLISION'))]);
 assert.equal(duplicate.filter((r)=>r.status==='fulfilled').length,1);assert.equal(duplicate.filter((r)=>r.status==='rejected').length,1);
});
test('MEM allocation skips collisions across both tables and reports exhaustion',async()=>{
 const numbers=Array.from({length:999},(_,i)=>({membership_no:`MEM${String(i+1).padStart(3,'0')}`}));
 await assert.rejects(allocateNumber({select:async(table)=>table==='Libraryusers_libraries'?numbers:[]}),/All MEM001/);
 const number=await allocateNumber({select:async(table)=>table==='Libraryusers_libraries'?[{membership_no:'mem001 '}]:[{membership_no:'MEM002'}]});assert.equal(number,'MEM003');
});
for(const [role,name]of[['Library User','existing'],['Volunteer','newvolunteer']])test(`register existing ${role} preserves person, password, registrations and balances`,async()=>{
 const{store,service}=setup();const before=structuredClone(store.state);const result=await service.registerExisting(context,{username:name,email:`${name}@example.invalid`,role,confirmed:true});
 assert.match(result.membership_no,/^MEM\d{3}$/);assert.deepEqual(store.state.Persons,before.Persons);
 for(const table of['Libraryusers_libraries','Volunteers_libraries'])for(const row of before[table])assert(store.state[table].some((actual)=>JSON.stringify(actual)===JSON.stringify(row)));
 await assert.rejects(service.registerExisting(context,{username:name,email:`${name}@example.invalid`,role,confirmed:true}),/already registered/);
});
test('registration requires exact identity confirmation, returns no unrelated records',async()=>{
 const{service}=setup();await assert.rejects(service.registerExisting(context,{username:'existing',email:'wrong@example.invalid',role:'Library User',confirmed:true}),/No eligible account/);
 await assert.rejects(service.registerExisting(context,{username:'existing',email:'existing@example.invalid',role:'Library User',confirmed:false}),/Confirm/);
});
test('editing shared profiles, other-library users, other Admins, roles and passwords is blocked',async()=>{
 const{service,store}=setup();const before=structuredClone(store.state);
 await assert.rejects(service.updateUser(context,10,personal()),/shared/);await assert.rejects(service.updateUser(context,13,personal()),/permitted scope/);await assert.rejects(service.updateUser(context,6,personal()),/permitted scope/);
 await assert.rejects(service.updateUser(context,11,{...personal(),role:'Admin'}),/cannot change/);await assert.rejects(service.updateUser(context,11,{...personal(),password:'x'}),/cannot change/);assert.deepEqual(store.state,before);
 await service.updateUser(context,11,personal('tutor-updated'));assert.equal(store.state.Persons.find((p)=>p.person_id===11).username,'tutor-updated');
});
test('safe removal preserves global person and other memberships, blocks credits and history',async()=>{
 const{store,service}=setup();await assert.rejects(service.removeUser(context,11),/Historical/);await assert.rejects(service.removeUser(context,12),/historical transactions/);await assert.rejects(service.removeUser(context,13),/permitted scope/);
 await assert.rejects(service.removeUser(context,10),/Historical/);
 store.state.Service_requests=[];await service.removeUser(context,10);
 assert(store.state.Persons.some((p)=>p.person_id===10));assert.equal(store.state.Libraryusers_libraries.filter((m)=>m.luid===10).length,1);assert.equal(store.state.Libraryusers_libraries.find((m)=>m.luid===10).credit_balance,8);
 store.state.Transactions=[];await service.removeUser(context,12);assert(store.state.Persons.some((p)=>p.person_id===12));assert.equal(store.state.Operators.length,0);
});
test('nonzero or unknown balance and unresolved requests prevent removal',async()=>{
 const{store,service}=setup();store.state.Service_requests=[];
 for(const balance of[4,null]){store.state.Libraryusers_libraries[0].credit_balance=balance;await assert.rejects(service.removeUser(context,10),/zero credit/);}
 store.state.Libraryusers_libraries[0].credit_balance=0;store.state.Service_requests=[{request_id:99,luid:10,service_id:null}];await assert.rejects(service.removeUser(context,10),/Historical/);
});
test('Admin authority is revalidated inside the write transaction',async()=>{
 const{store,service}=setup();store.state.Itadmins[0].library_id=2;await assert.rejects(service.saveReference(context,'cities',null,{city_name:'New City'}),/assignment changed/);
});
test('assigned library editing cannot reassign or access another library',async()=>{
 const{store,service}=setup();const data={library_name:'Updated',contact_no:'0123456789',email:'updated@example.invalid',street:'Main',location_id:1};
 const other=structuredClone(store.state.Libraries[1]);await service.updateLibrary(context,data);assert.equal(store.state.Libraries[0].library_name,'Updated');assert.deepEqual(store.state.Libraries[1],other);
 await assert.rejects(service.updateLibrary(context,{...data,library_id:2}),/cannot change/);await assert.rejects(service.updateLibrary(context,{...data,location_id:999}),/permitted scope/);
});
for(const[resource,data,table,key]of[['cities',{city_name:'New City'},'Cities','city_id'],['locations',{location_name:'New Place',city_id:1},'Locations','location_id'],['categories',{category_name:'New Category',description:'Useful'},'Service_categories','category_id']])test(`${resource}: create, duplicate protection, update and safe delete`,async()=>{
 const{store,service}=setup();const{id}=await service.saveReference(context,resource,null,data);await assert.rejects(service.saveReference(context,resource,null,data),/already exists/);
 const name=Object.keys(data)[0];await service.saveReference(context,resource,id,{...data,[name]:'Changed Name'});assert.equal(store.state[table].find((r)=>r[key]===id)[name],'Changed Name');
 await service.removeReference(context,resource,id);assert(!store.state[table].some((r)=>r[key]===id));await assert.rejects(service.removeReference(context,resource,1),/in use/);
});
test('own profile edit and password change protect identity and do not expose hashes',async()=>{
 const{store,service}=setup();await service.updateProfile(context,personal('alex-updated'));assert.equal(store.state.Persons.find((p)=>p.person_id===5).username,'alex-updated');
 await assert.rejects(service.updateProfile(context,{...personal(),person_id:6}),/cannot change/);
 const next={current_password:PASSWORD,password:'AnotherPassword123',confirm_password:'AnotherPassword123'};
 await assert.rejects(service.changePassword(context,{...next,current_password:'wrong'}),/current password/);
 const{hash}=await service.changePassword(context,next);assert(await bcrypt.compare(next.password,hash));assert(!await bcrypt.compare(PASSWORD,hash));
});
test('validation enforces actual schema lengths and password rules before transactions',async()=>{
 const{service,store}=setup();await assert.rejects(service.createUser(context,{...user(),first_name:'x'.repeat(101)}),/1–100/);
 await assert.rejects(service.createUser(context,{...user(),password:'weak',confirm_password:'weak'}),/12 characters/);
 await assert.rejects(service.saveReference(context,'categories',null,{category_name:'x'.repeat(156)}),/1–155/);assert.equal(store.events.length,0);
});

test('other-library request history is preserved without blocking removal of an unused local membership',async()=>{
 const{store,service}=setup();store.state.Services.push({service_id:2,vlid:2,category_id:1});store.state.Service_requests=[{request_id:2,service_id:2,luid:10}];
 await service.removeUser(context,10);assert.equal(store.state.Service_requests.length,1);assert.equal(store.state.Libraryusers_libraries.filter((m)=>m.luid===10).length,1);assert.equal(store.state.Libraryusers_libraries.find((m)=>m.luid===10).library_id,2);
});
test('registration rejects ambiguous usernames even when an email narrows one match',async()=>{
 const{store,service}=setup();store.state.Persons.push({...store.state.Persons.find((p)=>p.person_id===13),person_id:99,email:'different@example.invalid'});
 await assert.rejects(service.registerExisting(context,{username:'existing',email:'existing@example.invalid',role:'Library User',confirmed:true}),/No eligible account/);
});

test('membership-number exhaustion rolls back the new person and role',async()=>{
 const{store,service}=setup();store.state.Libraryusers_libraries=Array.from({length:999},(_,i)=>({llid:i+1,luid:10,library_id:2,membership_no:`MEM${String(i+1).padStart(3,'0')}`,credit_balance:0}));const before=structuredClone(store.state);
 await assert.rejects(service.createUser(context,user()),/All MEM001/);assert.deepEqual(store.state,before);assert.equal(store.events.at(-1),'rollback');
});
test('concurrent registration of the same person creates exactly one local membership',async()=>{
 const{store,service}=setup();const body={username:'existing',email:'existing@example.invalid',role:'Library User',confirmed:true};const results=await Promise.allSettled([service.registerExisting(context,body),service.registerExisting(context,body)]);
 assert.equal(results.filter((r)=>r.status==='fulfilled').length,1);assert.equal(store.state.Libraryusers_libraries.filter((m)=>m.luid===13&&m.library_id===1).length,1);
});
