const {activeMembership}=require('../backend/database/stages');
const {makeOperatorAppFixture}=require('./operator-app');
const {createVolunteerService}=require('../backend/volunteer/service');
const {SESSION_REASON,TRANSACTION_REASON}=require('../backend/volunteer/repository');
function makeVolunteerAppFixture() {
  const data=makeOperatorAppFixture(),{store,adminRepository}=data,state=store.state;
  state.Libraries.push({library_id:3,library_name:'Unregistered Library',location_id:1});
  state.Volunteers_libraries.push({vlid:3,volunteer_id:11,library_id:2,membership_no:'MEM006',credit_balance:12},{vlid:4,volunteer_id:14,library_id:1,membership_no:'MEM007',credit_balance:5});
  state.Services.push({service_id:4,vlid:3,service_name:'Library Two Teaching',description:'Second-library tutoring',category_id:1,time_credit:3,status_id:1,created_at:'2026-10-22'},
    {service_id:5,vlid:4,service_name:'Another Volunteer private',description:'Private same-library offering',category_id:1,time_credit:2,status_id:1},
    {service_id:6,vlid:1,service_name:'Rejected proposal',description:'Rejected example',category_id:1,time_credit:1,status_id:70});
  state.Service_requests.push({request_id:3,service_id:1,luid:10,request_reason:'Owned local request',request_date:'2026-10-22',status_id:40,note:'Preserve request note'},
    {request_id:4,service_id:1,luid:13,request_reason:'Mismatched membership',status_id:40},
    {request_id:5,service_id:4,luid:10,request_reason:'Library Two request',request_date:'2026-10-22',status_id:40},
    {request_id:6,service_id:5,luid:10,request_reason:'Another Volunteer private request',status_id:40},
    {request_id:7,service_id:2,luid:10,request_reason:'Unapproved service request',status_id:40},
    {request_id:8,service_id:1,luid:10,request_reason:'Previously rejected',status_id:70});
  const status=(id)=>store.state.Statuses.find((s)=>s.status_id===id)?.status_name?.trim();
  const memberships=(personId,libraryId)=>store.state.Volunteers_libraries.filter((m)=>activeMembership(m,store.stage) && store.state.Volunteers.some((v)=>v.volunteer_id===m.volunteer_id && v.person_id===personId) && store.state.Libraries.some((l)=>l.library_id===m.library_id) && (!libraryId || m.library_id===libraryId));
  const credits=(personId,libraryId)=>memberships(personId,libraryId).map((m)=>({id:m.vlid,library_id:m.library_id,library_name:store.state.Libraries.find((l)=>l.library_id===m.library_id).library_name,membership_no:m.membership_no,credit_balance:m.credit_balance}));
  function services(personId,libraryId){return store.state.Services.filter((s)=>memberships(personId,libraryId).some((m)=>m.vlid===s.vlid)).map((s)=>{const m=memberships(personId,libraryId).find((m)=>m.vlid===s.vlid);return{...s,id:s.service_id,status_name:status(s.status_id),category_name:store.state.Service_categories.find((c)=>c.category_id===s.category_id)?.category_name,library_id:m.library_id,library_name:store.state.Libraries.find((l)=>l.library_id===m.library_id).library_name,membership_no:m.membership_no};});}
  function requests(personId,libraryId){
    const offered=services(personId,libraryId);
    return store.state.Service_requests.flatMap((r)=>{
      const service=offered.find((s)=>s.id===r.service_id),user=store.state.Library_users.find((u)=>u.luid===r.luid),person=store.state.Persons.find((p)=>p.person_id===user?.person_id && p.role==='Library User');
      const registrations=store.state.Libraryusers_libraries.filter((m)=>m.luid===r.luid && m.library_id===service?.library_id && activeMembership(m,store.stage));
      if(!service || !person || !registrations.length)return[];
      return[{...r,id:r.request_id,service_name:service.service_name,status_name:status(r.status_id),library_id:service.library_id,library_name:service.library_name,requester:person.first_name+' '+person.last_name,can_decide:status(r.status_id)?.toLowerCase()==='pending' && service.status_name?.toLowerCase()==='approved' && registrations.length===1}];
    });
  }
  const volunteerRepository={
    async list(resource,personId,libraryId,options){
      if(['sessions','session-scheduling','transactions'].includes(resource))return{available:false,reason:resource==='transactions'?TRANSACTION_REASON:SESSION_REASON,rows:[],total:null,scope:'owned-memberships'};
      if(['categories','locations'].includes(resource))return adminRepository.list(resource,null,options);
      let rows=resource==='services'?services(personId,libraryId):resource==='requests'?requests(personId,libraryId):credits(personId,libraryId);
      if(options.id)rows=rows.filter((r)=>r.id===options.id);
      if(options.search)rows=rows.filter((r)=>JSON.stringify(r).toLowerCase().includes(options.search.toLowerCase()));
      if(options.status)rows=rows.filter((r)=>r.status_name?.toLowerCase()===options.status.toLowerCase());
      const total=rows.length;return{available:true,rows:structuredClone(rows.slice((options.page-1)*options.pageSize,options.page*options.pageSize)),total,page:options.page,pageSize:options.pageSize,scope:'owned-memberships'};
    },
    profile:adminRepository.profile,
    async dashboard(personId,libraryId){const offered=services(personId,libraryId),received=requests(personId,libraryId);return{counts:{total_services:offered.length,...Object.fromEntries(['pending','approved','rejected'].map((name)=>[name+'_services',offered.filter((s)=>s.status_name?.toLowerCase()===name).length])),requests_received:received.length,pending_requests:received.filter((r)=>r.status_name?.toLowerCase()==='pending').length,registered_libraries:new Set(memberships(personId,libraryId).map((m)=>m.library_id)).size},balances:credits(personId,libraryId),recentServices:offered.slice(-5).reverse(),scope:libraryId?'selected-library':'all-registered-libraries'};},
  };
  return{...data,volunteerRepository,volunteerService:createVolunteerService(store)};
}
module.exports={makeVolunteerAppFixture};
