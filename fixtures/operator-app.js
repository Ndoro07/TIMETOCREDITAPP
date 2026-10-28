const {activeMembership}=require('../backend/database/stages');
const {makeAdminAppFixture}=require('./admin-app');
const {createOperatorService}=require('../backend/operator/service');
const {UNAVAILABLE}=require('../backend/operator/repository');
function makeOperatorAppFixture() {
  const data=makeAdminAppFixture(),{store,adminRepository}=data;
  const state=store.state;
  state.Persons.push({...state.Persons.find((p)=>p.person_id===12),person_id:15,first_name:'Remote',username:'remote',email:'remote@example.invalid'});
  state.Operators.push({operator_id:15,person_id:15,library_id:2});
  state.Statuses.push({status_id:3,status_name:' Pending '},{status_id:5,status_name:'Rejected'});
  state.Services[0]={...state.Services[0],created_at:'2026-10-20',description:'Individual mathematics support'};
  state.Services.push({service_id:2,vlid:1,service_name:'Reading',description:'Reading support',category_id:1,time_credit:2,status_id:3,created_at:'2026-10-21',note:'Volunteer note: preserve this'},
    {service_id:3,vlid:2,service_name:'Private service',category_id:1,time_credit:3,status_id:3,note:'Private note'});
  state.Service_requests[0]={...state.Service_requests[0],request_reason:'Revision support',request_date:'2026-10-21'};
  state.Service_requests.push({request_id:2,service_id:3,luid:13,request_reason:'Private reason',status_id:3});
  // Unlinked sessions must never be read, even if their title or notes resemble a library.
  state.Online_sessions.push({session_id:99,session_title:'Private unlinked session',note:'Library One',status_id:4});
  const availability={available:false,reason:UNAVAILABLE};
  const safePerson=(id)=>{const p=store.state.Persons.find((p)=>p.person_id===id);return{first_name:p?.first_name,last_name:p?.last_name,username:p?.username,email:p?.email,phone:p?.phone};};
  const members=(libraryId)=>store.state.Libraryusers_libraries.filter((m)=>m.library_id===libraryId && activeMembership(m,store.stage)).flatMap((m)=>{
    const u=store.state.Library_users.find((u)=>u.luid===m.luid),p=store.state.Persons.find((p)=>p.person_id===u?.person_id&&p.role==='Library User'),l=store.state.Libraries.find((l)=>l.library_id===m.library_id);
    return p&&l?[{id:m.llid,membership_no:m.membership_no,...safePerson(p.person_id),library_name:l.library_name,credit_balance:m.credit_balance,library_id:m.library_id}]:[];
  });
  const volunteers=(libraryId)=>store.state.Volunteers_libraries.filter((m)=>m.library_id===libraryId && activeMembership(m,store.stage)).map((m)=>({id:m.vlid,...safePerson(store.state.Volunteers.find((v)=>v.volunteer_id===m.volunteer_id).person_id),membership_no:m.membership_no,library_id:libraryId,library_name:store.state.Libraries.find((l)=>l.library_id===libraryId).library_name,offered_services:store.state.Services.filter((s)=>s.vlid===m.vlid).length}));
  const services=async(libraryId)=>{
    const result=await adminRepository.list('services',libraryId,{page:1,pageSize:100000});
    return result.rows.filter((s)=>store.state.Volunteers_libraries.some((m)=>m.vlid===s.vlid && activeMembership(m,store.stage))).map((s)=>{const m=store.state.Volunteers_libraries.find((m)=>m.vlid===s.vlid),v=store.state.Volunteers.find((v)=>v.volunteer_id===m.volunteer_id),p=safePerson(v.person_id);return{...s,status_name:s.status_name?.trim(),volunteer:p.first_name+' '+p.last_name,category_name:store.state.Service_categories.find((c)=>c.category_id===s.category_id)?.category_name};});
  };
  const operatorRepository={
    async list(resource,libraryId,options){
      if(resource==='sessions')return{...availability,rows:[],total:null,scope:'library'};
      if(resource==='locations'||resource==='transactions')return adminRepository.list(resource,libraryId,options);
      let rows;
      if(resource==='members')rows=members(libraryId);
      if(resource==='volunteers')rows=volunteers(libraryId);
      if(resource==='services')rows=await services(libraryId);
      if(resource==='requests'){
        const local=await services(libraryId);
        rows=store.state.Service_requests.filter((r)=>local.some((s)=>s.id===r.service_id)).map((r)=>{const s=local.find((s)=>s.id===r.service_id),p=safePerson(store.state.Library_users.find((u)=>u.luid===r.luid)?.person_id);return{...r,id:r.request_id,service_name:s.service_name,volunteer:s.volunteer,requester:p.first_name+' '+p.last_name,status_name:store.state.Statuses.find((st)=>st.status_id===r.status_id)?.status_name?.trim(),library_id:libraryId};});
      }
      if(options.id)rows=rows.filter((r)=>r.id===options.id);
      if(options.search)rows=rows.filter((r)=>JSON.stringify(r).toLowerCase().includes(options.search.toLowerCase()));
      if(options.status)rows=rows.filter((r)=>r.status_name.trim().toLowerCase()===options.status.toLowerCase());
      const total=rows.length;return{available:true,rows:structuredClone(rows.slice((options.page-1)*options.pageSize,options.page*options.pageSize)),total,page:options.page,pageSize:options.pageSize,scope:'library'};
    },
    profile:adminRepository.profile,
    async dashboard(libraryId){const offered=await services(libraryId);return{counts:{total_services:offered.length,total_members:members(libraryId).length,total_volunteers:volunteers(libraryId).length,...Object.fromEntries(['pending','approved','rejected'].map((name)=>[name+'_services',offered.filter((s)=>s.status_name.toLowerCase()===name).length]))},recentServices:offered.slice(-5).reverse(),sessionAvailability:availability};},
    async reports(libraryId){const offered=await services(libraryId),requests=(await this.list('requests',libraryId,{page:1,pageSize:100000})).rows;const group=(rows)=>[...new Set(rows.map((r)=>r.status_name))].map((label)=>({label,value:rows.filter((r)=>r.status_name===label).length}));return{servicesByStatus:group(offered),requestsByStatus:group(requests),volunteersOffering:volunteers(libraryId).filter((v)=>v.offered_services).map((v)=>({label:v.first_name,value:v.offered_services})),pendingApprovals:offered.filter((s)=>s.status_name.toLowerCase()==='pending').map((s)=>({label:s.service_name,value:1})),memberships:[{label:'Library members',value:members(libraryId).length}],sessionsByStatus:null,sessionAvailability:availability};},
  };
  return{...data,operatorRepository,operatorService:createOperatorService(store)};
}
module.exports={makeOperatorAppFixture};
