const {activeMembership}=require('../backend/database/stages');
const {makeWriteStore}=require('./write-store');
const {createAdminService}=require('../backend/admin/service');
function makeAdminAppFixture() {
 const store=makeWriteStore();
 const specs={Admin:['Itadmins','itadmin_id'],Operator:['Operators','operator_id'],Volunteer:['Volunteers','volunteer_id'],'Library User':['Library_users','luid']};
 const safe=(person)=>Object.fromEntries(Object.entries(person||{}).filter(([key])=>key!=='password'));
 const identityRepository={
  async findByUsername(username){return structuredClone(store.state.Persons.filter((p)=>p.username.toLowerCase()===username.toLowerCase()));},
  async loadIdentity(personId){
   const persons=store.state.Persons.filter((p)=>p.person_id===personId);const roles=[];const memberships=[];
   for(const[role,[table,key]]of Object.entries(specs))for(const row of store.state[table].filter((r)=>r.person_id===personId)){
    roles.push({role,role_id:row[key]});
    const rows=role==='Volunteer'?store.state.Volunteers_libraries.filter((r)=>r.volunteer_id===row[key]):role==='Library User'?store.state.Libraryusers_libraries.filter((r)=>r.luid===row[key]):[row];
    for(const member of rows.filter((m)=>['Volunteer','Library User'].includes(role)?activeMembership(m,store.stage):true)){const library=store.state.Libraries.find((l)=>l.library_id===member.library_id);if(library)memberships.push({role,role_id:row[key],library_id:library.library_id,library_name:library.library_name});}
   }
   return structuredClone({persons,roles,memberships});
  },
 };
 function members(libraryId){
  const rows=[];
  for(const role of['Library User','Volunteer','Operator']){
   const[table,key]=specs[role];
   for(const roleRow of store.state[table]){
    const p=store.state.Persons.find((person)=>person.person_id===roleRow.person_id&&person.role===role);if(!p)continue;
    const memberships=role==='Operator'?[roleRow]:store.state[role==='Volunteer'?'Volunteers_libraries':'Libraryusers_libraries'].filter((r)=>r[key]===roleRow[key]);
    for(const member of memberships.filter((m)=>m.library_id===libraryId && (role==='Operator' || activeMembership(m,store.stage))))rows.push({...safe(p),id:p.person_id,library_id:libraryId,membership_no:member.membership_no,credit_balance:member.credit_balance,library_count:memberships.length});
   }
  }return rows;
 }
 const status=(id)=>store.state.Statuses.find((s)=>s.status_id===id)?.status_name;
 function services(libraryId){return store.state.Services.filter((s)=>store.state.Volunteers_libraries.some((v)=>v.vlid===s.vlid&&v.library_id===libraryId)).map((s)=>({...s,id:s.service_id,status_name:status(s.status_id)}));}
 function requests(libraryId){return store.state.Service_requests.filter((r)=>services(libraryId).some((s)=>s.id===r.service_id)).map((r)=>({...r,id:r.request_id,status_name:status(r.status_id)}));}
 const adminRepository={
  async list(resource,libraryId,options){
   if(resource==='sessions')return{available:false,reason:'No confirmed session-to-service relationship exists in the verified schema.',rows:[],total:null};
   let rows;
   if(resource==='users')rows=members(libraryId);
   if(resource==='cities')rows=store.state.Cities.map((r)=>({...r,id:r.city_id}));
   if(resource==='locations')rows=store.state.Locations.map((r)=>({...r,id:r.location_id,city_name:store.state.Cities.find((c)=>c.city_id===r.city_id)?.city_name}));
   if(resource==='categories')rows=store.state.Service_categories.map((r)=>({...r,id:r.category_id}));
   if(resource==='services')rows=services(libraryId);
   if(resource==='requests')rows=requests(libraryId);
   if(resource==='balances')rows=members(libraryId).filter((r)=>r.role!=='Operator');
   if(resource==='transactions')rows=store.state.Transactions.filter((t)=>requests(libraryId).some((r)=>r.id===t.request_id)).map((t)=>({...t,id:t.transaction_id,status_name:status(t.status_id)}));
   if(options.id)rows=rows.filter((r)=>r.id===options.id);
   if(options.search)rows=rows.filter((r)=>JSON.stringify(r).toLowerCase().includes(options.search.toLowerCase()));
   if(options.role)rows=rows.filter((r)=>r.role===options.role);
   if(options.status)rows=rows.filter((r)=>r.status_name===options.status);
   const total=rows.length;return{available:true,rows:structuredClone(rows.slice((options.page-1)*options.pageSize,options.page*options.pageSize)),total,page:options.page,pageSize:options.pageSize,scope:['cities','locations','categories'].includes(resource)?'global':'library'};
  },
  async library(id){return structuredClone(store.state.Libraries.find((l)=>l.library_id===id));},
  async profile(id){return safe(store.state.Persons.find((p)=>p.person_id===id));},
  async dashboard(id){const users=members(id),offered=services(id);return{counts:{library_users:users.filter((u)=>u.role==='Library User').length,volunteers:users.filter((u)=>u.role==='Volunteer').length,operators:users.filter((u)=>u.role==='Operator').length,approved_services:offered.filter((s)=>s.status_name==='Approved').length,pending_services:offered.filter((s)=>s.status_name==='Pending').length,service_requests:requests(id).length,online_sessions:null},recentServices:offered,sessionAvailability:{available:false,reason:'No confirmed session-to-service relationship exists in the verified schema.'},managementAvailable:true};},
  async reports(id){const people=members(id);return{usersByRole:['Library User','Volunteer','Operator'].map((role)=>({label:role,value:people.filter((p)=>p.role===role).length})),servicesByStatus:[{label:'Approved',value:services(id).length}],requestsByStatus:[{label:'Approved',value:requests(id).length}],sessionsByStatus:null,creditBalances:[{label:'Members',memberships:people.length,value:people.reduce((sum,p)=>sum+(p.credit_balance||0),0)}],transactionsByType:[],sessionAvailability:{available:false,reason:'No confirmed session relationship.'}};},
 };
 return{store,identityRepository,adminRepository,adminService:createAdminService(store)};
}
module.exports={makeAdminAppFixture};
