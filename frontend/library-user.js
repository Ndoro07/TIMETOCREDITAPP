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
    'joined-sessions':{
      title:'My Joined Sessions',
      description:'Sessions where your assigned Librarian confirmed you as Present. Opening a meeting link or submitting a request is not attendance.',
      columns:['session_title','service_name','volunteer','library_name','session_date','start_time','end_time','attendance_status','status_name'],
      detail:true
    },
    credits:{title:'My Credits',description:'Your recorded balance at each library, shown separately. A dash means no balance is recorded.',columns:['library_name','membership_no','credit_balance'],detail:true},
    transactions:{title:'Transaction History',description:'Verified Spent credits for sessions you attended. Only records for your own library memberships appear.',columns:['transaction_date','service_name','volunteer','library_name','membership_no','credit_amount','type_name'],detail:true},
    profile:{title:'Library User Profile',description:'Your personal details. Role, library registrations, membership numbers and balances are protected.'},
    'edit-profile':editProfile,'change-password':password,
  });
  document.querySelector('.header-role').textContent='Library User';sidebar.setAttribute('aria-label','Library User Navigation');
  buildNavigation([
    ['home','Dashboard',null],['services','Services',[['Browse Services','services'],['My Service Requests','requests']]],
    ['sessions','Sessions',[['Available Sessions','sessions'],['My Joined Sessions','joined-sessions']]],
    ['library','My Libraries',[['View','my-libraries']]],
    ['credits','Time Credits',[['My Credits','credits'],['Transaction History','transactions']]],
    ['profile','My Profile',[['View Profile','profile'],['Edit Profile','edit-profile'],['Change Password','change-password']]],
  ]);
}
// Consistent directory headings and counts on every Library User list page.
function libraryUserListIntro(box,page,data){
  const headings={
    services:['Available Learning Services','Explore approved volunteer-led learning support at your registered libraries.'],
    requests:['My Learning Requests','Review your submitted requests and the latest response from each volunteer.'],
    sessions:['Available Learning Sessions','See eligible sessions and their schedules. Joining a link does not record attendance.'],
    'joined-sessions':['My Confirmed Attendance','Only sessions where your Librarian recorded you as Present are listed here. This does not automatically mean credits were processed.'],
    credits:['My Library Credit Balances','Credit balances are shown separately for each of your registered libraries.'],
    transactions:['My Time-Credit Transactions','Review verified time-credit transactions associated with your own memberships.']
  };
  if(!Object.hasOwn(headings,page))return;
  const title=box.querySelector('h2');
  if(!title)return;
  box.classList.add('library-user-directory-panel');
  title.textContent=headings[page][0];
  const header=element('div',undefined,'library-user-directory-header');
  const count=element('span',new Intl.NumberFormat().format(data.total)+' '+(data.total===1?'record':'records'),'library-user-directory-count');
  title.replaceWith(header);
  header.append(title,count);
  box.append(element('p',headings[page][1],'library-user-directory-description'));
}

// Read-only profile presentation; never invent or edit memberships from a profile.
function libraryUserProfileOverview(data){
  const card=panel('My Account Details');
  card.classList.add('library-user-profile-panel');
  const summary=element('div',undefined,'library-user-profile-overview');
  const first=String(data.first_name||'').trim(),last=String(data.last_name||'').trim();
  const initials=[first,last].filter(Boolean).map(value=>value[0].toUpperCase()).join('')||'LU';
  const avatar=element('span',initials,'library-user-profile-avatar');
  avatar.setAttribute('aria-hidden','true');
  const identityBlock=element('div',undefined,'library-user-profile-identity');
  identityBlock.append(element('p','LIBRARY USER ACCOUNT','library-user-profile-overline'));
  identityBlock.append(element('h3',[first,last].filter(Boolean).join(' ')||display(data.username),'library-user-profile-name'));
  if(data.username)identityBlock.append(element('p','@'+String(data.username),'library-user-profile-username'));
  summary.append(avatar,identityBlock);
  const count=identity?.libraries?.length||0;
  summary.append(element('span',count+' '+(count===1?'registered library':'registered libraries'),'library-user-profile-library-count'));
  card.append(summary);

  const fields=[['Username','username'],['Role','role'],['Email Address','email'],
    ['Contact Number','phone'],['Street Address','street'],
    ['Location','location_name'],['City','city_name']];
  const details=element('dl',undefined,'library-user-profile-details');
  for(const [caption,key] of fields){
    const item=element('div',undefined,'library-user-profile-detail');
    item.append(element('dt',caption),element('dd',key==='role'?'Library User':display(data[key])));
    details.append(item);
  }
  card.append(details);
  const actions=element('div',undefined,'library-user-profile-footer');
  actions.append(element('p','Your role, registered libraries, membership numbers and credit balances are protected.','library-user-profile-note'));
  const link=element('a','View My Libraries','library-user-profile-link');link.href='#my-libraries';
  actions.append(link);card.append(actions);
  return card;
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

// Educational images are hosted locally as a single reusable photo sprite.
// Values and eligibility on each service card still come only from the secure API.
function libraryUserServicePhoto(category){
  const normalized=String(category||'').trim().toLowerCase().replace(/&/g,'and').replace(/[^a-z0-9]+/g,' ');
  if(normalized.includes('academic'))return 'academic';
  if(normalized.includes('tutor'))return 'tutoring';
  if(normalized.includes('program')||normalized.includes('coding'))return 'programming';
  if(normalized.includes('computer'))return 'computer';
  if(normalized.includes('study')||normalized.includes('exam'))return 'study';
  if(normalized.includes('research'))return 'research';
  if(normalized.includes('digital')||normalized.includes('internet'))return 'digital';
  if(normalized.includes('career')||normalized.includes('carrer')||normalized.includes('mentorship'))return 'career';
  return 'default';
}
function libraryUserBrowseBanner(){
  const banner=element('div',undefined,'library-user-services-banner');
  const mark=element('span',undefined,'library-user-services-banner-icon');
  mark.append(dashboardMetricIcon('services'));
  const copy=element('div',undefined,'library-user-services-banner-copy');
  copy.append(element('h2','Discover Learning Services'),
    element('p','Explore educational support offered by volunteers in your registered libraries.'));
  banner.append(mark,copy);
  return banner;
}
// Same approved navy/teal Request Details layout, using an authorized service record.
function libraryUserServiceDetails(record){
  const main=element('div',undefined,'request-details library-user-service-details');
  const summary=element('section',undefined,'request-details-summary');
  const copy=element('div',undefined,'request-details-summary-copy');
  copy.append(element('p','LEARNING SUPPORT SERVICE','request-details-overline'),
    element('h3',display(record.service_name),'request-details-service-name'));
  const status=element('span',display(record.status_name),'request-details-status');
  status.dataset.status=String(record.status_name||'').trim().toLowerCase();
  summary.append(copy,status);
  main.append(summary);

  const picture=element('div',undefined,'library-user-service-photo library-user-service-detail-photo');
  picture.dataset.category=libraryUserServicePhoto(record.category_name);
  picture.setAttribute('role','img');
  picture.setAttribute('aria-label',display(record.category_name)+' learning illustration');
  main.append(picture);

  const infoSection=element('section',undefined,'request-details-section');
  infoSection.append(element('h3','Service Information','request-details-section-heading'));
  const infoFields=element('dl',undefined,'request-details-grid');
  for(const [caption,value,isWide] of [
    ['Description',record.description,true],
    ['Category',record.category_name,false],
    ['Time Credits',record.time_credit,false]
  ]){
    const field=element('div',undefined,'request-details-item');
    if(isWide)field.classList.add('request-details-item--wide');
    field.append(element('dt',caption),element('dd',display(value)));
    infoFields.append(field);
  }
  infoSection.append(infoFields);
  main.append(infoSection);

  const people=element('section',undefined,'request-details-section');
  people.append(element('h3','Volunteer & Library','request-details-section-heading'));
  const items=element('dl',undefined,'request-details-grid');
  for(const [caption,value,initials] of [
    ['Volunteer',record.volunteer,'VO'],
    ['Library',record.library_name,'LB']
  ]){
    const item=element('div',undefined,'request-details-person');
    const icon=element('span',initials,'request-details-person-avatar');
    icon.setAttribute('aria-hidden','true');
    const person=element('div',undefined,'request-details-person-copy');
    person.append(element('dt',caption),element('dd',display(value)));
    item.append(icon,person);
    items.append(item);
  }
  people.append(items);
  main.append(people);
  return main;
}
function libraryUserServiceCards(rows){
  const grid=element('div',undefined,'library-user-service-grid');
  for(const record of rows){
    const card=element('article',undefined,'library-user-service-card');
    const photo=element('div',undefined,'library-user-service-photo');
    photo.dataset.category=libraryUserServicePhoto(record.category_name);
    photo.setAttribute('role','img');
    photo.setAttribute('aria-label',String(record.category_name||'Library learning')+' illustration');
    const status=element('span',display(record.status_name),'library-user-service-status');
    status.dataset.status=String(record.status_name||'').trim().toLowerCase();
    photo.append(status);
    const body=element('div',undefined,'library-user-service-body');
    body.append(element('p','LEARNING SUPPORT SERVICE','library-user-service-overline'),
      element('h3',display(record.service_name),'library-user-service-title'),
      element('p',display(record.description),'library-user-service-description'));
    const category=element('span',display(record.category_name),'library-user-service-category');
    category.dataset.category=photo.dataset.category;
    body.append(category);
    const meta=element('dl',undefined,'library-user-service-meta');
    for(const [caption,value] of [['Volunteer',record.volunteer],['Library',record.library_name],['Time credits',record.time_credit]]){
      const row=element('div',undefined,'library-user-service-meta-row');
      row.append(element('dt',caption),element('dd',display(value)));
      meta.append(row);
    }
    body.append(meta);
    const actions=element('div',undefined,'library-user-service-actions');
    const view=element('button','View Details','secondary library-user-service-view');
    view.type='button';
    view.addEventListener('click',async()=>{
      view.disabled=true;
      try{
        const {record:details}=await api('services/'+record.id);
        if(currentPage()!=='services')return;
        document.querySelector('#dialog-title').textContent='Service Details';
        dialog.classList.add('request-details-dialog','library-user-service-dialog');
        document.querySelector('#record-details').replaceChildren(libraryUserServiceDetails(details));
        dialog.showModal();
      }catch(error){notification.textContent=error.message;notification.className='';}
      finally{view.disabled=false;}
    });
    const request=element('button','Request Service','library-user-service-request');
    request.type='button';
    request.addEventListener('click',()=>openServiceRequest(record));
    actions.append(view,request);
    body.append(actions);
    card.append(photo,body);
    grid.append(card);
  }
  return grid;
}
function serviceRequestActions(cell,row){cell.append(action('Request Service',()=>openServiceRequest(row),'library-user-request-action'));}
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
