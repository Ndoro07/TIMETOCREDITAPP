// Volunteer pages reuse the protected workspace's navigation, tables, forms and dialogs.
function configureVolunteerWorkspace() {
  const editProfile=pages['edit-profile'],password=pages['change-password'];
  for(const key of Object.keys(pages))delete pages[key];
  Object.assign(pages,{
    dashboard:{title:'Volunteer Dashboard',description:'Your learning services, requests and separate membership balances.'},
    'offer-service':{title:'Offer Service',description:'Offer a service at one of your registered libraries for Librarian review.',form:'offering'},
    services:{title:'Manage My Services',description:'Your offered services across registered memberships. Existing offerings are read-only to preserve Librarian approval.',columns:['service_name','category_name','library_name','time_credit','created_at','status_name'],detail:true},
    requests:{title:'Manage Requests',description:'Review eligible pending requests for your approved services. Decisions do not transfer time credits.',columns:['id','service_name','requester','request_reason','request_date','status_name','library_name'],detail:true},
    'schedule-session':{title:'Schedule Session',description:'Choose approved requests, a date and a meeting link. Save your session when database creation is enabled.',resource:'session-scheduling',form:'session-plan'},
    sessions:{title:'Manage My Sessions',description:'Read-only sessions for your approved services and eligible requests. Linked requests do not prove attendance.',columns:['session_title','service_name','library_name','session_date','start_time','end_time','platform','linked_requests','status_name'],detail:true},
    credits:{title:'My Credits',description:'Recorded balances for each of your library memberships, shown separately. A dash means no balance is recorded.',columns:['library_name','membership_no','credit_balance'],detail:true},
    transactions:{title:'Transaction History',description:'Verified Earned credits for your registered-library services. Records appear after the Librarian processes confirmed attendance.',columns:['transaction_date','service_name','requester','library_name','membership_no','credit_amount','type_name'],detail:true},
    profile:{title:'Volunteer Profile',description:'Your personal details. Role, library registrations and credit balances are protected.'},
    'edit-profile':editProfile,'change-password':password,
  });
  pages['create-group-session']={...pages['schedule-session'],title:'Create Group Session',description:'Create one shared session for approved requests in your registered library, or validate a preview when saving is unavailable.'};
  document.querySelector('.header-role').textContent='Volunteer';
  sidebar.setAttribute('aria-label','Volunteer Navigation');
  buildNavigation([
    ['home','Dashboard',null],['services','Services',[['Offer Service','offer-service'],['Manage My Services','services']]],
    ['services','Service Requests',[['Manage Requests','requests']]],['sessions','Sessions',[['Create Group Session','create-group-session'],['Schedule Session','schedule-session'],['Manage My Sessions','sessions']]],
    ['credits','Time Credits',[['My Credits','credits'],['Transaction History','transactions']]],
    ['profile','My Profile',[['View Profile','profile'],['Edit Profile','edit-profile'],['Change Password','change-password']]],
  ]);
}
function volunteerStats(counts) {
  const stats=element('div',undefined,'stats');
  const cards=[['registered_libraries','Registered Libraries','credits'],['total_services','Total Services Offered','services'],['pending_services','Pending Services','services','Pending'],['approved_services','Approved Services','services','Approved'],['rejected_services','Rejected Services','services','Rejected'],['requests_received','Requests Received','requests'],['pending_requests','Pending Requests','requests','Pending']];
  for(const [key,caption,page,status] of cards){
    const card=element('a',undefined,'stat stat-link');card.href='#'+page;
    card.append(element('span',caption,'stat-label'),element('strong',counts[key]==null?'Unavailable':new Intl.NumberFormat().format(counts[key]),'stat-value'),element('span',memberScopeLabel(),'stat-hint'));
    card.addEventListener('click',()=>{state.set(page,{page:1,...(status?{status}:{})});if(currentPage()===page)render();});stats.append(card);
  }
  return stats;
}
async function renderVolunteerDashboard(run) {
  const data=await api('dashboard');if(run!==generation)return;
  content.replaceChildren(volunteerStats(data.counts));
  const registered=panel('Registered libraries');registered.append(element('p',identity.libraries.map((l)=>l.library_name).join(' · ')));content.append(registered);
  const quick=panel('Quick access'),actions=element('div',undefined,'quick-actions');
  for(const [caption,page] of [['Offer Service','offer-service'],['Manage My Services','services'],['Manage Requests','requests'],['Plan Group Session','create-group-session'],['My Sessions','sessions']]){const link=element('a',caption);link.href='#'+page;actions.append(link);}
  quick.append(actions);content.append(quick);
  const balances=panel('Membership credit balances');
  balances.append(data.balances.length?table(data.balances,['library_name','membership_no','credit_balance']):element('p','No membership balances in this scope.','empty'));content.append(balances);
  const recent=panel('Recent services');recent.append(data.recentServices.length?table(data.recentServices,['service_name','library_name','created_at','status_name']):element('p','You have not offered any services in this scope.','empty'));content.append(recent);
}
async function renderOfferingForm(run) {
  const categories=await optionsFor('categories');if(run!==generation)return;
  if(!categories.length){content.replaceChildren(info('No service categories are available. Ask your library Admin to add a category before offering a service.'));return;}
  const fields=[{name:'library_id',label:'Library',numeric:true,choices:identity.libraries.map((l)=>({value:l.library_id,label:l.library_name}))},
    {name:'service_name',label:'Service Name',max:100},{name:'description',label:'Description',type:'textarea',max:300},
    {name:'category_id',label:'Service Category',numeric:true,choices:categories},{name:'time_credit',label:'Time Credits',type:'number',numeric:true,min:1,max:2147483647},
    {name:'note',label:'Note',type:'textarea',max:150,optional:true}];
  const values={library_id:memberLibraryId || (identity.libraries.length===1?identity.libraries[0].library_id:'')};
  const form=await buildForm(fields,values,async(data)=>{
    const result=await api('services','POST',data);memberLibraryId=String(data.library_id);state.set('services',{page:1});await saved(result.message,'services');
  },()=>{location.hash='services';},{warning:'Your new service will be Pending until a Librarian reviews it.'});
  if(run!==generation)return;
  const box=panel('Offer Service');box.append(form);content.replaceChildren(box);
}
function requestDecisionActions(cell,row) {
  if(row.can_decide!==true && row.can_decide!==1)return;
  for(const decision of ['approve','reject'])cell.append(action(decision==='approve'?'Approve':'Reject',()=>confirmDecision(row,decision,'requests'),'text-button'));
}
