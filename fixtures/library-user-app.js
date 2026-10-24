const {activeMembership}=require('../backend/database/stages');
const {makeVolunteerAppFixture}=require('./volunteer-app');
const {createLibraryUserService}=require('../backend/library-user/service');
const {resolveStatus}=require('../backend/auth/statuses');
const {SESSION_REASON,JOINED_REASON,TRANSACTION_REASON}=require('../backend/library-user/repository');
function makeLibraryUserAppFixture(){
  const data=makeVolunteerAppFixture(),{store,adminRepository}=data,state=store.state;
  state.Persons.push({...state.Persons.find((p)=>p.person_id===10),person_id:16,first_name:'Other Reader',username:'other-reader',email:'other-reader@example.invalid'});
  state.Library_users.push({luid:16,person_id:16});state.Libraryusers_libraries.push({llid:4,luid:16,library_id:1,membership_no:'MEM008',credit_balance:6});
  state.Volunteers_libraries.push({vlid:5,volunteer_id:14,library_id:3,membership_no:'MEM009',credit_balance:4});
  state.Services.push({service_id:8,vlid:5,service_name:'Unregistered library service',description:'Not accessible to shared',category_id:1,time_credit:2,status_id:1,note:'Private Volunteer note'},
    {service_id:9,vlid:1,service_name:'Digital literacy',description:'Learn safe digital skills',category_id:2,time_credit:2,status_id:1,note:'Internal service note'},
    {service_id:10,vlid:3,service_name:'Library Two Computing',description:'Computer learning',category_id:2,time_credit:3,status_id:1});
  state.Service_requests.push({request_id:9,service_id:9,luid:16,request_reason:'Private other-reader reason',status_id:40,note:'Private moderation note'},
    {request_id:10,service_id:10,luid:13,request_reason:'Private existing-user reason',status_id:1},
    {request_id:11,service_id:8,luid:10,request_reason:'Unregistered membership request',status_id:40},
    {request_id:12,service_id:10,luid:10,request_reason:'Rejected previous computing request',request_date:'2026-10-23',status_id:70});
  const status=(id)=>store.state.Statuses.find((s)=>s.status_id===id)?.status_name?.trim();
  const memberships=(personId,libraryId)=>store.state.Libraryusers_libraries.filter((m)=>activeMembership(m,store.stage) && store.state.Library_users.some((u)=>u.luid===m.luid && u.person_id===personId) && store.state.Libraries.some((l)=>l.library_id===m.library_id) && (!libraryId || m.library_id===libraryId));
  const credits=(personId,libraryId)=>memberships(personId,libraryId).map((m)=>({id:m.llid,library_id:m.library_id,library_name:store.state.Libraries.find((l)=>l.library_id===m.library_id).library_name,membership_no:m.membership_no,credit_balance:m.credit_balance}));
  function services(personId,libraryId){
    const approved=resolveStatus(store.state.Statuses,'approved');
    return store.state.Services.flatMap((s)=>{
      const offeredAt=store.state.Volunteers_libraries.find((m)=>m.vlid===s.vlid && activeMembership(m,store.stage)),volunteer=store.state.Volunteers.find((v)=>v.volunteer_id===offeredAt?.volunteer_id),person=store.state.Persons.find((p)=>p.person_id===volunteer?.person_id && p.role==='Volunteer');
      if(s.status_id!==approved || !person || !memberships(personId,libraryId).some((m)=>m.library_id===offeredAt?.library_id))return[];
      return[{id:s.service_id,service_name:s.service_name,description:s.description,category_id:s.category_id,category_name:store.state.Service_categories.find((c)=>c.category_id===s.category_id)?.category_name,time_credit:s.time_credit,status_name:status(s.status_id),volunteer:person.first_name+' '+person.last_name,library_id:offeredAt.library_id,library_name:store.state.Libraries.find((l)=>l.library_id===offeredAt.library_id).library_name}];
    });
  }
  function requests(personId,libraryId){
    const users=store.state.Library_users.filter((u)=>u.person_id===personId);
    return store.state.Service_requests.flatMap((r)=>{
      const service=store.state.Services.find((s)=>s.service_id===r.service_id),offeredAt=store.state.Volunteers_libraries.find((m)=>m.vlid===service?.vlid && activeMembership(m,store.stage));
      if(!users.some((u)=>u.luid===r.luid) || !memberships(personId,libraryId).some((m)=>m.library_id===offeredAt?.library_id))return[];
      const volunteer=store.state.Volunteers.find((v)=>v.volunteer_id===offeredAt.volunteer_id),person=store.state.Persons.find((p)=>p.person_id===volunteer?.person_id && p.role==='Volunteer');
      return[{id:r.request_id,service_id:r.service_id,service_name:service.service_name,request_reason:r.request_reason,request_date:r.request_date,status_name:status(r.status_id),volunteer:person?person.first_name+' '+person.last_name:'',library_id:offeredAt.library_id,library_name:store.state.Libraries.find((l)=>l.library_id===offeredAt.library_id).library_name}];
    });
  }
  const libraryUserRepository={
    async list(resource,personId,libraryId,options){
      if(['sessions','joined-sessions','transactions'].includes(resource))return{available:false,reason:resource==='transactions'?TRANSACTION_REASON:resource==='joined-sessions'?JOINED_REASON:SESSION_REASON,rows:[],total:null,scope:'registered-memberships'};
      if(['categories','locations'].includes(resource))return adminRepository.list(resource,null,options);
      let rows=resource==='services'?services(personId,libraryId):resource==='requests'?requests(personId,libraryId):credits(personId,libraryId);
      if(options.id)rows=rows.filter((r)=>r.id===options.id);if(options.search)rows=rows.filter((r)=>JSON.stringify(r).toLowerCase().includes(options.search.toLowerCase()));
      if(options.categoryId)rows=rows.filter((r)=>r.category_id===options.categoryId);if(options.status)rows=rows.filter((r)=>r.status_name?.toLowerCase()===options.status.toLowerCase());
      rows.sort((a,b)=>a.id-b.id);const total=rows.length;return{available:true,rows:structuredClone(rows.slice((options.page-1)*options.pageSize,options.page*options.pageSize)),total,page:options.page,pageSize:options.pageSize,scope:'registered-memberships'};
    },
    profile:adminRepository.profile,
    async dashboard(personId,libraryId){resolveStatus(store.state.Statuses,'pending');const offered=services(personId,libraryId),received=requests(personId,libraryId);return{
      counts:{registered_libraries:new Set(memberships(personId,libraryId).map((m)=>m.library_id)).size,available_services:offered.length,total_requests:received.length,pending_requests:received.filter((r)=>r.status_name?.toLowerCase()==='pending').length,approved_requests:received.filter((r)=>r.status_name?.toLowerCase()==='approved').length,available_sessions:null},
      balances:credits(personId,libraryId),recentRequests:received.sort((a,b)=>(Date.parse(b.request_date)||0)-(Date.parse(a.request_date)||0)||b.id-a.id).slice(0,5),sessionAvailability:{available:false,reason:SESSION_REASON},scope:libraryId?'selected-library':'all-registered-libraries'};},
  };
  return{...data,libraryUserRepository,libraryUserService:createLibraryUserService(store)};
}
module.exports={makeLibraryUserAppFixture};
