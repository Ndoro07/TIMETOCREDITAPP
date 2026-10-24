// Volunteer pages reuse the protected workspace's navigation, tables, forms and dialogs.
let volunteerLibraryId='';
const volunteerScopedPages=new Set(['dashboard','services','requests','credits','transactions','sessions','schedule-session']);
function volunteerScopeLabel() {
  return volunteerLibraryId ? identity.libraries.find((l)=>String(l.library_id)===volunteerLibraryId)?.library_name || 'Registered library' : identity.libraries.length>1?'All registered libraries':identity.libraries[0].library_name;
}
function configureVolunteerWorkspace() {
  const editProfile=pages['edit-profile'],password=pages['change-password'];
  for(const key of Object.keys(pages))delete pages[key];
  Object.assign(pages,{
    dashboard:{title:'Volunteer Dashboard',description:'Your learning services, requests and separate membership balances.'},
    'offer-service':{title:'Offer Service',description:'Offer a service at one of your registered libraries for Librarian review.',form:'offering'},
    services:{title:'Manage My Services',description:'Your offered services across registered memberships. Existing offerings are read-only to preserve Librarian approval.',columns:['service_name','category_name','library_name','time_credit','created_at','status_name'],detail:true},
    requests:{title:'Manage Requests',description:'Review eligible pending requests for your approved services. Decisions do not transfer time credits.',columns:['id','service_name','requester','request_reason','request_date','status_name','library_name'],detail:true},
    'schedule-session':{title:'Schedule Session',description:'Scheduling will be available when sessions can be securely linked to your approved requests.',resource:'session-scheduling'},
    sessions:{title:'Manage My Sessions',description:'Your session information will be available after the required database integration.'},
    credits:{title:'My Credits',description:'Recorded balances for each of your library memberships, shown separately. A dash means no balance is recorded.',columns:['library_name','membership_no','credit_balance'],detail:true},
    transactions:{title:'Transaction History',description:'A personal transaction history requires a verified link to your membership credit account.'},
    profile:{title:'Volunteer Profile',description:'Your personal details. Role, library registrations and credit balances are protected.'},
    'edit-profile':editProfile,'change-password':password,
  });
  document.querySelector('.header-role').textContent='Volunteer';
  sidebar.setAttribute('aria-label','Volunteer Navigation');
  buildNavigation([
    ['home','Dashboard',null],['services','Services',[['Offer Service','offer-service'],['Manage My Services','services']]],
    ['services','Service Requests',[['Manage Requests','requests']]],['sessions','Sessions',[['Schedule Session','schedule-session'],['Manage My Sessions','sessions']]],
    ['credits','Time Credits',[['My Credits','credits'],['Transaction History','transactions']]],
    ['profile','My Profile',[['View Profile','profile'],['Edit Profile','edit-profile'],['Change Password','change-password']]],
  ]);
}
function appendVolunteerLibraryFilter(page) {
  if(!volunteerScopedPages.has(page))return;
  const wrapper=element('div',undefined,'workspace-filter');
  const caption=element('label','Library scope');caption.htmlFor='workspace-library';
  const select=element('select');select.id='workspace-library';select.add(new Option('All registered libraries',''));
  for(const library of identity.libraries)select.add(new Option(library.library_name,String(library.library_id)));
  select.value=volunteerLibraryId;
  select.addEventListener('change',()=>{
    volunteerLibraryId=select.value;
    for(const [key,options] of state)state.set(key,{...options,page:1});
    render();
  });
  wrapper.append(caption,select);document.querySelector('#page-actions').append(wrapper);
}
function volunteerStats(counts) {
  const stats=element('div',undefined,'stats');
  const cards=[['registered_libraries','Registered Libraries','credits'],['total_services','Total Services Offered','services'],['pending_services','Pending Services','services','Pending'],['approved_services','Approved Services','services','Approved'],['rejected_services','Rejected Services','services','Rejected'],['requests_received','Requests Received','requests'],['pending_requests','Pending Requests','requests','Pending']];
  for(const [key,caption,page,status] of cards){
    const card=element('a',undefined,'stat stat-link');card.href='#'+page;
    card.append(element('span',caption,'stat-label'),element('strong',counts[key]==null?'Unavailable':new Intl.NumberFormat().format(counts[key]),'stat-value'),element('span',volunteerScopeLabel(),'stat-hint'));
    card.addEventListener('click',()=>{state.set(page,{page:1,...(status?{status}:{})});if(currentPage()===page)render();});stats.append(card);
  }
  return stats;
}
async function renderVolunteerDashboard(run) {
  const data=await api('dashboard');if(run!==generation)return;
  content.replaceChildren(volunteerStats(data.counts));
  const registered=panel('Registered libraries');registered.append(element('p',identity.libraries.map((l)=>l.library_name).join(' · ')));content.append(registered);
  const quick=panel('Quick access'),actions=element('div',undefined,'quick-actions');
  for(const [caption,page] of [['Offer Service','offer-service'],['Manage My Services','services'],['Manage Requests','requests']]){const link=element('a',caption);link.href='#'+page;actions.append(link);}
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
  const values={library_id:volunteerLibraryId || (identity.libraries.length===1?identity.libraries[0].library_id:'')};
  const form=await buildForm(fields,values,async(data)=>{
    const result=await api('services','POST',data);volunteerLibraryId=String(data.library_id);state.set('services',{page:1});await saved(result.message,'services');
  },()=>{location.hash='services';},{warning:'Your new service will be Pending until a Librarian reviews it.'});
  if(run!==generation)return;
  const box=panel('Offer Service');box.append(form);content.replaceChildren(box);
}
function requestDecisionActions(cell,row) {
  if(row.can_decide!==true && row.can_decide!==1)return;
  for(const decision of ['approve','reject'])cell.append(action(decision==='approve'?'Approve':'Reject',()=>confirmDecision(row,decision,'requests'),'text-button'));
}
