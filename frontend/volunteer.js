// Volunteer pages reuse the protected workspace's navigation, tables, forms and dialogs.
function configureVolunteerWorkspace() {
  const editProfile=pages['edit-profile'],password=pages['change-password'];
  for(const key of Object.keys(pages))delete pages[key];
  Object.assign(pages,{
    dashboard:{title:'Volunteer Dashboard',description:'A clear overview of your services, requests and credits.'},
    libraries:{title:'My Libraries',description:'View the libraries where you are registered as a Volunteer.'},
    'offer-service':{title:'Offer Service',description:'Offer a service at one of your registered libraries for Librarian review.',form:'offering'},
    services:{title:'Manage My Services',description:'Your offered services across registered memberships. Existing offerings are read-only to preserve Librarian approval.',columns:['service_name','category_name','library_name','time_credit','created_at','status_name'],detail:true},
    requests:{title:'Manage Requests',description:'Review eligible pending requests for your approved services. Decisions do not transfer time credits.',columns:['service_name','requester','request_reason','request_date','status_name','library_name'],detail:true},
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
  // Simple role-based navigation. Existing edit/password and group scheduling routes remain available.
  buildNavigation([
    ['home','Dashboard',null],
    ['services','My Services',[['Offer','offer-service'],['Manage My Services','services']]],
    ['users','Service Requests',[['Manage Requests','requests']]],
    ['sessions','Sessions',[['Schedule Session','schedule-session'],['Manage My Sessions','sessions']]],
    ['credits','Time-Credits',[['My Credits','credits'],['Transaction History','transactions']]],
    ['library','My Libraries',[['View','libraries']]],
    ['profile','My Profile',[['View Profile','profile'],['Edit Profile','edit-profile'],['Change Password','change-password']]],
  ]);
}
// Consistent record headings and counts on each Volunteer directory page.
function volunteerListIntro(box,page,data) {
  const descriptions={
    services:'Your own services, their libraries and approval decisions.',
    requests:'Requests for your approved services. Approve or reject eligible pending requests.',
    sessions:'Scheduled sessions and meeting details associated with your services.',
    credits:'Time-credit balances are shown separately for each registered library.',
    transactions:'Verified credit history after a Librarian processes confirmed attendance.',
  };
  const heading=box.querySelector('h2');
  const header=element('div',undefined,'volunteer-list-header');
  heading.replaceWith(header);
  const amount=Number(data.total);
  const count=Number.isFinite(amount)?new Intl.NumberFormat().format(amount):'—';
  header.append(heading,element('span',count+' '+(amount===1?'record':'records'),'volunteer-list-count'));
  box.classList.add('volunteer-directory-panel');
  box.append(element('p',descriptions[page]||'Review your registered-library records.','volunteer-list-description'));
}

// Volunteer profile styling is presentation-only and uses the protected /profile response.
function renderVolunteerProfileOverview(data) {
  const box=panel('Volunteer Profile');
  box.classList.add('volunteer-profile-panel');
  const first=String(data.first_name||identity.first_name||'').trim();
  const last=String(data.last_name||identity.last_name||'').trim();
  const fullName=[first,last].filter(Boolean).join(' ')||'Volunteer';
  const initials=[first,last].filter(Boolean).slice(0,2).map(name=>name[0].toUpperCase()).join('')||'V';
  const banner=element('div',undefined,'volunteer-profile-overview');
  const avatar=element('span',initials,'volunteer-profile-avatar');
  avatar.setAttribute('aria-hidden','true');
  const details=element('div');
  details.append(
    element('p','MY ACCOUNT','volunteer-profile-overline'),
    element('h3',fullName,'volunteer-profile-name'),
    element('p',data.username?'@'+data.username:'Volunteer account','volunteer-profile-username')
  );
  banner.append(avatar,details);
  box.append(banner,detailGrid(data),element('p',
    'Your volunteer role, registered libraries and time-credit balances cannot be changed from this profile.',
    'volunteer-profile-note'));
  return box;
}
// Read-only library membership list from the authenticated Volunteer identity.
// Do not fetch or expose data for libraries outside the signed-in user's memberships.
async function renderVolunteerLibraries(run) {
  if(run!==generation)return;
  const libraries=Array.isArray(identity.libraries)?identity.libraries:[];
  const container=panel('Registered Libraries');
  container.classList.add('volunteer-libraries-panel');
  const heading=container.querySelector('h2');
  const header=element('div',undefined,'volunteer-libraries-header');
  heading.replaceWith(header);
  header.append(heading,element('span',libraries.length+' '+(libraries.length===1?'library':'libraries'),'volunteer-libraries-count'));
  container.append(element('p','These are the libraries where your Volunteer account is registered. You can offer services only at your registered libraries.','volunteer-libraries-intro'));
  if(!libraries.length) {
    container.append(element('p','No registered library memberships are available for this account.','empty'));
    content.replaceChildren(container);
    return;
  }
  const grid=element('div',undefined,'volunteer-libraries-grid');
  for(const library of libraries) {
    const card=element('article',undefined,'volunteer-library-card');
    const top=element('div',undefined,'volunteer-library-card-top');
    const emblem=element('span',undefined,'volunteer-library-card-icon');
    emblem.append(volunteerDashboardIcon('library'));
    const status=element('span','Registered','volunteer-library-status');
    top.append(emblem,status);
    const name=element('h3',display(library.library_name),'volunteer-library-card-name');
    card.append(top,name);
    const actions=element('div',undefined,'volunteer-library-card-actions');
    const services=element('a','My Services','volunteer-library-link');
    services.href='#services';
    const credits=element('a','My Credits','volunteer-library-link volunteer-library-link--secondary');
    credits.href='#credits';
    actions.append(services,credits);
    card.append(actions);
    grid.append(card);
  }
  container.append(grid);
  content.replaceChildren(container);
}
// The Volunteer dashboard uses the existing verified counts and balances; no new API calls.
function volunteerDashboardIcon(name) {
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
  icon.classList.add('volunteer-metric-svg');
  icon.setAttribute('viewBox','0 0 24 24');
  icon.setAttribute('aria-hidden','true');
  icon.setAttribute('focusable','false');
  const use=document.createElementNS('http://www.w3.org/2000/svg','use');
  use.setAttribute('href','/library-icons.svg#'+name);
  icon.append(use);
  return icon;
}
function volunteerStats(counts,{compact=false}={}) {
  const stats=element('div',undefined,'stats');
  const cards=[
    ['total_services','Services Offered','services',null,'services','Learning services you submitted'],
    ['approved_services','Approved Services','services','Approved','services','Available to library users'],
    ['pending_services','Pending Services','services','Pending','reports','Awaiting Librarian approval'],
    ['requests_received','Requests Received','requests',null,'users','Requests from library users'],
    ['pending_requests','Pending Requests','requests','Pending','sessions','Waiting for your response'],
    ['registered_libraries','Registered Libraries','credits',null,'library','Your library memberships'],
    ['rejected_services','Rejected Services','services','Rejected','services','Services not approved'],
  ];
  for(const [key,caption,page,status,icon,description] of (compact?cards.filter(([key])=>key!=='rejected_services'):cards)){
    const card=element('a',undefined,'stat stat-link'+(compact?' volunteer-metric':''));
    card.href='#'+page;
    const value=counts[key]==null?'Unavailable':new Intl.NumberFormat().format(counts[key]);
    if(compact){
      card.dataset.metric=key;
      const heading=element('div',undefined,'volunteer-metric-heading');
      const iconBox=element('span',undefined,'volunteer-metric-icon');
      iconBox.append(volunteerDashboardIcon(icon));
      heading.append(element('span',caption,'stat-label'),iconBox);
      card.append(heading,element('strong',value,'stat-value'),element('span',description,'volunteer-metric-footnote'));
    }else{
      card.append(element('span',caption,'stat-label'),element('strong',value,'stat-value'),element('span',memberScopeLabel(),'stat-hint'));
    }
    card.addEventListener('click',()=>{
      state.set(page,{page:1,...(status?{status}:{})});
      if(currentPage()===page)render();
    });
    stats.append(card);
  }
  return stats;
}
async function renderVolunteerDashboard(run) {
  const data=await api('dashboard');if(run!==generation)return;
  content.replaceChildren();

  const overview=element('div',undefined,'volunteer-overview-heading');
  const heading=element('div');
  heading.append(element('p','YOUR ACTIVITY','volunteer-overline'),element('h2','At a glance'));
  overview.append(heading,element('p','Your services and requests across the selected library scope.','volunteer-overview-note'));
  content.append(overview,volunteerStats(data.counts,{compact:true}));

  // A simple explanation for lecturers: credits depend on verified attendance.
  const journey=element('section',undefined,'volunteer-journey');
  const journeyTop=element('div',undefined,'volunteer-journey-header');
  journeyTop.append(element('h2','How volunteering earns credits'),element('p','Credits are awarded only after a Librarian confirms attendance and processes the session.'));
  journey.append(journeyTop);
  const steps=element('ol',undefined,'volunteer-steps');
  for(const [index,label] of ['Offer a service','Librarian approves','Help learners online','Attendance confirmed','Credits recorded'].entries()){
    const step=element('li',undefined,'volunteer-step');
    step.append(element('span',String(index+1).padStart(2,'0'),'volunteer-step-number'),element('span',label,'volunteer-step-label'));
    steps.append(step);
  }
  journey.append(steps);
  content.append(journey);

  const details=element('div',undefined,'volunteer-dashboard-details');
  const balances=panel('My Time Credits');
  balances.classList.add('volunteer-balance-panel');
  balances.append(element('p','Balances are kept separately for each registered library.','volunteer-panel-note'));
  if(data.balances.length){
    const accounts=element('div',undefined,'volunteer-credit-accounts');
    for(const account of data.balances){
      const row=element('div',undefined,'volunteer-credit-account');
      const description=element('div',undefined,'volunteer-credit-account-meta');
      description.append(element('strong',account.library_name,'volunteer-credit-library'),element('span','Membership: '+display(account.membership_no),'volunteer-credit-membership'));
      const creditValue=element('div',undefined,'volunteer-credit-value');
      creditValue.append(element('strong',display(account.credit_balance),'volunteer-credit-number'),element('span','credits','volunteer-credit-unit'));
      row.append(description,creditValue);accounts.append(row);
    }
    balances.append(accounts);
  }else{
    balances.append(element('p','No membership balances recorded for this library scope.','empty'));
  }
  const history=element('a','View transaction history','volunteer-panel-link');history.href='#transactions';
  balances.append(history);
  details.append(balances);

  const recent=panel('Recent Services');
  recent.classList.add('volunteer-recent-panel');
  recent.append(element('p','Latest services offered and their approval status.','volunteer-panel-note'));
  recent.append(data.recentServices.length
    ?table(data.recentServices,['service_name','library_name','created_at','status_name'])
    :element('p','You have not offered any services in this library scope.','empty'));
  const services=element('a','Manage my services','volunteer-panel-link');services.href='#services';
  recent.append(services);
  details.append(recent);
  content.append(details);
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
  const box=panel('Offer Service');box.classList.add('volunteer-form-panel');
  box.append(element('p','Enter the learning service you can provide. Only your registered libraries are available, and a Librarian must approve your offer before it becomes visible.','volunteer-form-intro'));
  box.append(form);content.replaceChildren(box);
}
function requestDecisionActions(cell,row) {
  if(row.can_decide!==true && row.can_decide!==1)return;
  for(const decision of ['approve','reject'])cell.append(action(decision==='approve'?'Approve':'Reject',()=>confirmDecision(row,decision,'requests'),'text-button'));
}
