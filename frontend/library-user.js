// Library User pages use the same navigation, scope selector, tables, forms and dialogs.
function configureLibraryUserWorkspace(){
  const editProfile=pages['edit-profile'],password=pages['change-password'];
  for(const key of Object.keys(pages))delete pages[key];
  Object.assign(pages,{
    dashboard:{title:'Library User Dashboard',description:'See your learning requests, sessions and time credits at a glance.'},
    'my-libraries':{title:'My Libraries',description:'View the libraries where you are registered, your membership details, and your time-credit balances.'},
    services:{title:'Browse Services',description:'Approved services at your registered libraries. Choose a service to request educational support.',columns:['service_name','description','category_name','volunteer','library_name','time_credit','status_name'],detail:true},
    requests:{title:'My Service Requests',description:'Your requests at libraries where you remain registered. Refresh or revisit to see Volunteer responses.',columns:['service_name','volunteer','library_name','request_date','request_reason','status_name'],detail:true},
    sessions:{title:'Available Sessions',description:'Sessions linked to your approved requests at registered libraries. Join during the recorded session time; opening a link is not attendance.',columns:['session_title','service_name','volunteer','library_name','session_date','start_time','end_time','platform','status_name'],detail:true},
    'joined-sessions':{title:'My Joined Sessions',description:'Attendance must be recorded before joined-session information can be displayed.'},
    credits:{title:'My Credits',description:'Your recorded balance at each library, shown separately. A dash means no balance is recorded.',columns:['library_name','membership_no','credit_balance'],detail:true},
    transactions:{title:'Transaction History',description:'Verified Spent credits for sessions you attended. Only records for your own library memberships appear.',columns:['transaction_date','service_name','volunteer','library_name','membership_no','credit_amount','type_name'],detail:true},
    profile:{title:'Library User Profile',description:'Your personal details. Role, library registrations, membership numbers and balances are protected.'},
    'edit-profile':editProfile,'change-password':password,
  });
  pages['my-sessions']={...pages.sessions,title:'My Sessions',resource:'sessions'};
  document.querySelector('.header-role').textContent='Library User';sidebar.setAttribute('aria-label','Library User Navigation');
  buildNavigation([
    ['home','Dashboard',null],['services','Services',[['Browse Services','services'],['My Service Requests','requests']]],
    ['sessions','Sessions',[['My Sessions','my-sessions'],['Available Sessions','sessions'],['My Joined Sessions','joined-sessions']]],
    ['library','My Libraries',[['View','my-libraries']]],
    ['credits','Time Credits',[['My Credits','credits'],['Transaction History','transactions']]],
    ['profile','My Profile',[['View Profile','profile'],['Edit Profile','edit-profile'],['Change Password','change-password']]],
  ]);
}
function libraryUserStats(counts) {
  return dashboardMetricGrid(counts,[
    ['available_services','Approved Services','services',null,'services','Learning support you can request','teal'],
    ['total_requests','My Requests','requests',null,'reports','Requests you have submitted','blue'],
    ['approved_requests','Approved Requests','requests','Approved','services','Accepted support requests','teal'],
    ['pending_requests','Pending Requests','requests','Pending','sessions','Awaiting a volunteer response','amber'],
    ['available_sessions','Available Sessions','sessions',null,'sessions','Sessions linked to your requests','blue'],
    ['registered_libraries','Registered Libraries','my-libraries',null,'library','Libraries where you are registered','slate'],
  ]);
}
// Presentation-only dashboard: reuse the verified scoped API and preserve every existing workflow.
async function renderLibraryUserDashboard(run) {
  const data=await api('dashboard'); if(run!==generation)return;
  content.replaceChildren();

  const overview=dashboardOverview('At a glance','Your services, requests and sessions in one place.');
  overview.classList.add('library-user-overview');
  const metrics=libraryUserStats(data.counts);
  metrics.classList.add('library-user-metrics');
  content.append(overview,metrics);

  const details=element('div',undefined,'role-dashboard-details library-user-dashboard-details');
  details.append(dashboardCreditPanel(data.balances,'Library User'));

  const recent=panel('Recent Requests');
  recent.classList.add('role-dashboard-recent-panel', 'library-user-recent-panel');
  recent.append(element('p','Your latest learning requests and their status.','role-dashboard-panel-note'));
  recent.append(data.recentRequests.length
    ?table(data.recentRequests,['service_name','library_name','request_date','status_name'])
    :element('p','No requests recorded for your selected libraries.','empty'));
  recent.append(dashboardPanelLink('View all requests','requests'));
  details.append(recent);
  content.append(details);

  const note=element('p','Time credits change only after attendance is confirmed and the Librarian processes the session.','library-user-attendance-note');
  content.append(note);
  if(!data.sessionAvailability.available)content.append(info(data.sessionAvailability.reason));
}

/**
 * Read-only membership overview using the existing authenticated, person-scoped
 * /api/library-user/credits endpoint. Never fetch arbitrary Library IDs.
 * The overview always lists ALL registered libraries, even if a separate
 * service/credit page currently has a selected library filter.
 */
async function renderLibraryUserLibraries(run){
  const accounts=[];
  let page=1;
  while(true){
    const result=await api('credits?page='+page+'&pageSize=100');
    if(run!==generation)return;
    if(!result.available){content.replaceChildren(info(result.reason));return;}
    accounts.push(...result.rows);
    if(accounts.length>=result.total||!result.rows.length)break;
    page+=1;
  }
  if(run!==generation)return;

  const section=panel('My Registered Libraries');
  section.classList.add('library-user-libraries-panel');
  const heading=section.querySelector('h2');
  const header=element('div',undefined,'library-user-libraries-header');
  heading.replaceWith(header);
  header.append(heading,element('span',new Set(accounts.map(account=>account.library_id)).size+' registered '+(new Set(accounts.map(account=>account.library_id)).size===1?'library':'libraries'),'library-user-libraries-count'));
  section.append(element('p','Only libraries linked to your own active Library User memberships are shown. Balances belong to each library separately.','library-user-libraries-description'));

  if(!accounts.length){
    section.append(element('p','You do not currently have any active library registrations.','empty'));
    content.replaceChildren(section);
    return;
  }
  const grid=element('div',undefined,'library-user-libraries-grid');
  for(const account of accounts){
    const card=element('article',undefined,'library-user-library-card');
    const top=element('div',undefined,'library-user-library-card-top');
    const emblem=element('span',undefined,'library-user-library-icon');
    emblem.append(dashboardMetricIcon('library'));
    top.append(emblem,element('span','Registered','library-user-library-status'));
    card.append(top,element('h3',display(account.library_name),'library-user-library-name'));
    const details=element('dl',undefined,'library-user-library-details');
    for(const [caption,value] of [['Membership number',account.membership_no],['Time-credit balance',account.credit_balance]]){
      const row=element('div',undefined,'library-user-library-detail');
      row.append(element('dt',caption),element('dd',display(value)));
      details.append(row);
    }
    card.append(details);
    const actions=element('div',undefined,'library-user-library-actions');
    for(const [caption,pageName,secondary] of [['Browse Services','services',false],['My Credits','credits',true]]){
      const link=element('a',caption,'library-user-library-action'+(secondary?' library-user-library-action--secondary':''));
      link.href='#'+pageName;
      link.addEventListener('click',()=>{
        memberLibraryId=String(account.library_id);
        state.set(pageName,{page:1});
        if(currentPage()===pageName)render();
      });
      actions.append(link);
    }
    card.append(actions);
    grid.append(card);
  }
  section.append(grid);
  content.replaceChildren(section);
}
function serviceRequestActions(cell,row){cell.append(action('Request Service',()=>openServiceRequest(row),'text-button'));}
async function openServiceRequest(row){
  const request=++editorRequest,requestedPage=currentPage();
  try{
    const {record}=await api(`services/${row.id}`);
    const form=await buildForm([{name:'request_reason',label:'Request Reason',type:'textarea',max:155}],{},async(data)=>{
      const result=await api('requests','POST',{service_id:record.id,...data});
      memberLibraryId=String(result.library_id);state.set('requests',{page:1});await saved(result.message.replace(/\s*\(status\s+\d+\)/gi,''),'requests');
    },()=>dialog.close(),{submitLabel:'Submit',warning:'Your request will be Awaiting Response from Volunteer. Submitting does not deduct time credits. Existing Pending or Approved requests prevent a duplicate.'});
    if(request!==editorRequest || requestedPage!==currentPage())return;
    document.querySelector('#dialog-title').textContent='Request Service';
    document.querySelector('#record-details').replaceChildren(detailGrid({service_name:record.service_name,description:record.description,volunteer:record.volunteer,library_name:record.library_name,time_credit:record.time_credit}),form);dialog.showModal();
  }catch(error){notification.textContent=error.message;notification.className='';}
}
