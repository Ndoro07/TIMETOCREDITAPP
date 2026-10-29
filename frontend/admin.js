const content = document.querySelector('#content');
const notification = document.querySelector('#notification');
const sidebar = document.querySelector('#sidebar');
sidebar.tabIndex = 0;
const toggle = document.querySelector('#nav-toggle');
const backdrop = document.querySelector('#nav-backdrop');
const title = document.querySelector('#page-title');
const dialog = document.querySelector('#record-dialog');
const state = new Map();
let identity;
let csrfToken;
let generation = 0;
let flashMessage = '';
let editorRequest = 0;
let activeAdminMemberMenu = null;
let activeAdminMemberTrigger = null;


let isLibrarian = false;
let isVolunteer = false;
let isLibraryUser = false;
const roleCaption = (value) => value === 'Operator' ? 'Librarian' : value;
const pages = {
  dashboard: { title: 'Admin dashboard', description: 'An overview of learning, membership and activity at your library.' },
  users: { title: 'Manage Users', description: 'Review Library Users, Volunteers and Librarians registered at your assigned library.', columns: ['member','role','library','membership_no'], detail: true },
  library: { title: 'Library', description: 'View your assigned library details and contact information.' },
  cities: { title: 'Cities', description: 'Shared city reference data used across all libraries.', global: true, columns: ['city_name'], detail: true },
  locations: { title: 'Locations', description: 'Shared locations and their associated cities.', global: true, columns: ['location_name','city_name'], detail: true },
  categories: { title: 'Service categories', description: 'Shared learning and volunteer service categories.', global: true, columns: ['category_name','description'], detail: true },
  services: { title: 'Services', description: 'Read-only oversight. Volunteers offer services; Librarians approve or reject them.', columns: ['service_name','category_name','volunteer','description','time_credit','status_name','created_at'], detail: true },
  requests: { title: 'Service requests', description: 'Requests for services offered at your library. Volunteers manage request decisions.', columns: ['requester','service_name','request_reason','request_date','status_name','volunteer'], detail: true },
  sessions: { title: 'Online sessions', description: 'Read-only sessions with fully verified request, service and library bindings. Linked requests are not attendance.', columns: ['session_title','service_name','volunteer','session_date','start_time','end_time','platform','linked_requests','status_name'], detail: true },
  balances: { title: 'Credit balances', description: 'Current membership balances in your library. Manual credit adjustments are not available.', columns: ['first_name','last_name','role','membership_no','credit_balance'] },
  transactions: { title: 'Transactions', description: 'Credit history associated with service requests at your library.', columns: ['transaction_date','service_name','credit_amount','type_name','operator','status_name'], detail: true },
  reports: { title: 'Library reports', description: 'Library-scoped summaries based on current database records.' },
  profile: { title: 'My profile', description: 'Your account information and library assignment.' },
};
Object.assign(pages, {
  'add-user': {title:'Add user',description:'Create an account and registration at your assigned library.',form:'user'},
  'register-member': {title:'Register existing member',description:'Register a known Volunteer or Library User without changing their existing account.',form:'register'},
  'manage-library': {title:'Edit Library',description:'Update contact and location details for your assigned library.',form:'library'},
  'edit-profile': {title:'Edit my profile',description:'Update your own account details. Your role and library assignment stay protected.',form:'profile'},
  'change-password': {title:'Change password',description:'Verify your current password to choose a new one.',form:'password'},
});
for (const resource of ['cities','locations','categories']) pages['manage-'+resource]={...pages[resource],title:'Manage '+resource,resource,manage:true};
// Administrator navigation: short, clear sections with existing page destinations.
// Editing actions remain available inside their management pages.
const adminNavigation = [
  ['home','Dashboard',null],
  ['users','Users',[['Manage','users']]],
  ['library','Libraries',[['Manage','library']]],
  ['location','Locations',[['Manage','manage-locations']]],
  ['categories','Service Categories',[['Manage','manage-categories']]],
  ['services','Services',[['Monitor Services','services'],['Monitor Service Requests','requests']]],
  ['sessions','Session',[['Monitor Sessions','sessions']]],
  ['credits','Time-Credits',[['View Credit Balances','balances'],['View Transactions','transactions']]],
  ['reports','Reports',[['Library Reports','reports']]],
  ['profile','Profile',[['View Profile','profile']]],
];
function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}
function label(key) {
  if(isLibraryUser){const captions={category_name:'Service Category',time_credit:'Time Credits',status_name:currentPage()==='services'?'Service Status':'Status'};if(Object.hasOwn(captions,key))return captions[key];}
  if(isVolunteer){
    const captions={created_at:'Date Offered',category_name:'Category',time_credit:'Time Credits',requester:'Requesting Library User',status_name:currentPage()==='requests'?'Request Status':'Status'};
    if(Object.hasOwn(captions,key))return captions[key];
  }
  if(isLibrarian && currentPage()==='services'){
    const serviceLabels={category_name:'Category',time_credit:'Time Credits',created_at:'Date Offered',status_name:'Status'};
    if(Object.hasOwn(serviceLabels,key))return serviceLabels[key];
  }
  if (key === 'can_decide') return 'Eligible for a Decision'; if (key === 'operator') return 'Librarian'; if (key === 'phone') return 'Phone Number'; if (key === 'membership_no') return 'Membership Number'; if (key === 'credit_balance') return 'Current Time-Credit Balance'; return key.replace(/_/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase()); }
function display(value) { return value === null || value === undefined || value === '' ? '—' : String(value); }
function setNavigation(open, returnFocus = false) {
  sidebar.hidden = !open; backdrop.hidden = !open;
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  if (returnFocus) toggle.focus();
}
toggle.addEventListener('click', () => setNavigation(sidebar.hidden));
backdrop.addEventListener('click', () => setNavigation(false, true));
document.addEventListener('click', (event) => {
  if (!sidebar.hidden && !sidebar.contains(event.target) && !toggle.contains(event.target)) setNavigation(false);
});
document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !sidebar.hidden) setNavigation(false, true); });
document.querySelector('#close-dialog').addEventListener('click', () => dialog.close());
dialog.addEventListener('close', () => {
  dialog.classList.remove('reference-editor-dialog','librarian-review-dialog','request-details-dialog','library-user-service-dialog','admin-user-dialog');
  if (!dialog.open) document.querySelector('#record-details').replaceChildren();
});
dialog.addEventListener('cancel', (event) => { if (dialog.dataset.busy === 'true') event.preventDefault(); });

function buildNavigation(groups) {
  const target = document.querySelector('#navigation'); target.replaceChildren();
  const adminMenu=identity?.role==='Admin';
  const librarianMenu=identity?.role==='Operator';
  const volunteerMenu=identity?.role==='Volunteer';
  const libraryUserMenu=identity?.role==='Library User';
  const compactMenu=adminMenu||librarianMenu||volunteerMenu||libraryUserMenu;
  sidebar.classList.toggle('admin-menu',adminMenu);
  sidebar.classList.toggle('librarian-menu',librarianMenu);
  sidebar.classList.toggle('volunteer-menu',volunteerMenu);
  sidebar.classList.toggle('library-user-menu',libraryUserMenu);
  if(compactMenu) {
    // Native details/summary supports keyboard navigation; only one section opens at a time.
    document.querySelector('.sidebar-heading').firstChild.textContent=
      adminMenu?'ADMINISTRATOR WORKSPACE ':librarianMenu?'LIBRARIAN WORKSPACE ':volunteerMenu?'VOLUNTEER WORKSPACE ':'LIBRARY USER WORKSPACE ';
  }
  for (const [icon, group, links] of groups) {
    const glyph = document.createElementNS('http://www.w3.org/2000/svg','svg');
    glyph.classList.add('nav-icon'); glyph.setAttribute('viewBox','0 0 24 24'); glyph.setAttribute('aria-hidden','true'); glyph.setAttribute('focusable','false');
    const use = document.createElementNS('http://www.w3.org/2000/svg','use'); use.setAttribute('href',`/library-icons.svg#${icon}`); glyph.append(use);
    const linkFor = (text,page) => {
      const link = element('a',text); link.href = `#${page}`; link.dataset.page = page;
      link.addEventListener('click',() => {setNavigation(false); if(currentPage() === page) render();});
      return link;
    };
    if (!links) {
      const link = linkFor(group,'dashboard'); link.className='nav-direct'; link.prepend(glyph); target.append(link);
    } else {
      const details = element('details'), summary = element('summary');
      summary.append(glyph,document.createTextNode(group)); details.append(summary);
      for (const [text,page] of links) {
        const submenuLink=linkFor(text,page);
        // 'Manage' is concise on screen; assistive technology gets its full context.
        if(compactMenu && text==='Manage')submenuLink.setAttribute('aria-label',`Manage ${group}`);
        details.append(submenuLink);
      }
      if(compactMenu) details.addEventListener('toggle',()=>{
        if(details.open) for(const other of target.querySelectorAll('details')) {
          if(other!==details)other.open=false;
        }
      });
      target.append(details);
    }
  }
}
function configureWorkspace() {
  isLibrarian = identity.role === 'Operator';
  isVolunteer = identity.role === 'Volunteer';
  isLibraryUser = identity.role === 'Library User';
  if (isLibraryUser) {configureLibraryUserWorkspace();return;}
  if (isVolunteer) {configureVolunteerWorkspace(); return;}
  if (!isLibrarian) {document.querySelector('.header-role').textContent='Administration';sidebar.setAttribute('aria-label','Admin navigation');buildNavigation(adminNavigation);return;}
  const editProfile=pages['edit-profile'],password=pages['change-password'];
  for (const key of Object.keys(pages)) delete pages[key];
  Object.assign(pages,{
    dashboard:{title:'Librarian Dashboard',description:'A clear overview of activity at your library.'},
    services:{title:'Manage Services',description:'Review services at your library. Only pending services can be approved or rejected.',columns:['service_name','category_name','volunteer','description','time_credit','created_at','status_name'],detail:true},
    requests:{title:'View Requests',description:'Read-only service request monitoring. Volunteers manage decisions for their own services.',columns:['requester','service_name','request_reason','request_date','status_name','volunteer'],detail:true},
    members:{title:'Library Members',description:'Read-only Library User memberships at your assigned library. Balances and numbers belong to this library only.',columns:['membership_no','first_name','last_name','username','email','phone','library_name','credit_balance'],detail:true},
    volunteers:{title:'Library Volunteers',description:'Read-only Volunteer registrations and service activity at your library.',columns:['first_name','last_name','username','membership_no','library_name','offered_services'],detail:true},
    sessions:{title:'Monitor Sessions',description:'Monitor sessions at your library. Complete eligible sessions first; attendance confirmation and time-credit processing remain separate.',columns:['session_title','service_name','volunteer','session_date','start_time','end_time','platform','status_name','linked_requests','note'],detail:true},
    transactions:{title:'View Transactions',description:'Read-only Earned and Spent time-credit transactions for your assigned library.',columns:['transaction_date','service_name','credit_amount','type_name','operator','status_name'],detail:true},
    reports:{title:'Library Reports',description:'Library-scoped service decisions, requests and membership summaries.'},
    profile:{title:'Librarian Profile',description:'Your account details and assigned library.'},
    'edit-profile':editProfile,'change-password':password,
  });
  // Dedicated Librarian-only attendance and credit wizard; not a Sessions-list action.
  pages['process-transactions']={
    title:'Process Credits',
    description:'Select a completed session, confirm actual attendance, and securely process time credits.'
  };
  document.querySelector('.header-role').textContent='Librarian';
  sidebar.setAttribute('aria-label','Librarian Navigation');
  buildNavigation([
    ['home','Dashboard',null],
    ['services','Services',[['Manage Services','services']]],
    ['reports','Service Requests',[['View Requests','requests']]],
    ['sessions','Sessions',[['Monitor Sessions','sessions']]],
    ['credits','Time-Credits',[['Process Credits','process-transactions'],['View Transactions','transactions']]],
    ['users','Members',[['Library Users','members'],['Volunteers','volunteers']]],
    ['reports','Reports',[['Library Reports','reports']]],
    ['profile','Profile',[['View Profile','profile']]],
  ]);
}

function currentPage() { return location.hash.slice(1) || 'dashboard'; }
async function api(route, method = 'GET', body, operationKey) {
  const url = new URL(`/api/${isLibraryUser ? 'library-user' : isVolunteer ? 'volunteer' : isLibrarian ? 'operator' : 'admin'}/${route}`,location.origin);
  if((isVolunteer || isLibraryUser) && method==='GET' && memberLibraryId && !(isLibraryUser && currentPage()==='my-libraries') && /^(dashboard|services|requests|credits|sessions|session-scheduling|joined-sessions|transactions)([/?]|$)/.test(route))url.searchParams.set('libraryId',memberLibraryId);
  const response = await fetch(url, { method, headers: method === 'GET' ? {} : {'Content-Type':'application/json','X-CSRF-Token':csrfToken,...(operationKey?{'Idempotency-Key':operationKey}:{})}, body: body === undefined ? undefined : JSON.stringify(body) });
  if (response.status === 401) { location.assign('/login'); throw new Error('Your session has ended. Please log in.'); }
  const data = await response.json();
  if (!response.ok) { const error=new Error(data.error || 'The requested information is unavailable.'); error.status=response.status; throw error; }
  if (data.csrfToken) csrfToken = data.csrfToken;
  return data;
}
function displayStatus(record) {
  if((isVolunteer||isLibraryUser)&&currentPage()==='requests')return ({3:'Awaiting Response from Volunteer',4:'Approved, Awaiting Scheduled Session',5:'Rejected'})[record.status_id]||record.status_name;
  return record.status_name;
}
// Show the Administrator's library as clear, read-only details.
// Editing is intentionally a separate page opened through the Edit action.
function renderAdminLibraryDetails(data) {
  const container=panel('Library Details');
  container.classList.add('admin-library-details');
  const summary=element('div',undefined,'admin-library-summary');
  const iconWrapper=element('span',undefined,'admin-library-symbol');
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('focusable','false');
  const use=document.createElementNS('http://www.w3.org/2000/svg','use');
  use.setAttribute('href','/library-icons.svg#library');
  svg.append(use);iconWrapper.append(svg);
  const name=element('div',undefined,'admin-library-identity');
  name.append(element('p','YOUR ASSIGNED LIBRARY','admin-library-eyebrow'));
  name.append(element('h3',display(data.library_name),'admin-library-name'));
  name.append(element('p','Library details and contact information','admin-library-summary-note'));
  summary.append(iconWrapper,name);
  container.append(summary);

  const grid=element('dl',undefined,'admin-library-info-grid');
  const fields=[
    ['Contact Number','contact_no'],
    ['Email Address','email'],
    ['Street Address','street'],
    ['Location','location_name'],
    ['City','city_name'],
  ];
  for (const [caption,key] of fields) {
    const item=element('div',undefined,'admin-library-info');
    item.append(element('dt',caption),element('dd',display(data[key])));
    grid.append(item);
  }
  container.append(grid);
  return container;
}
// Technical identifiers remain available to application logic, but are not
// displayed as record details (for any role). Membership numbers are user-facing.
function isInternalDetailId(key) {
  return /^(?:id|ttid|luid|vlid|llid|[a-z][a-z0-9_]*_ids?)$/i.test(key) || /[a-z0-9](?:Id|Ids)$/.test(key);
}
function detailGrid(record) {
  const list = element('dl', undefined, 'detail-grid');
  for (const [key, value] of Object.entries(record)) {
    if (isInternalDetailId(key)) continue;
    const item = element('div');
    item.append(
      element('dt',label(key)),
      element('dd',display(key === 'role' ? roleCaption(value) : key==='status_name'?displayStatus(record):value))
    );
    list.append(item);
  }
  return list;
}
// Curated, read-only request view: only meaningful details, no database IDs.
function requestDetails(record) {
  const main=element('div',undefined,'request-details');
  const summary=element('section',undefined,'request-details-summary');
  const summaryCopy=element('div',undefined,'request-details-summary-copy');
  summaryCopy.append(
    element('p','LEARNING SUPPORT REQUEST','request-details-overline'),
    element('h3',display(record.service_name),'request-details-service-name')
  );
  const state=element('span',displayStatus(record),'request-details-status');
  state.dataset.status=String(record.status_name||'').trim().toLowerCase();
  summary.append(summaryCopy,state);
  main.append(summary);

  const information=element('section',undefined,'request-details-section');
  information.append(element('h3','Request Information','request-details-section-heading'));
  const infoGrid=element('dl',undefined,'request-details-grid');
  const fields=[
    ['Request Date','request_date'],
    ['Reason for Request','request_reason'],
    ['Librarian / Volunteer Note','note'],
  ];
  for(const [caption,key] of fields) {
    const item=element('div',undefined,'request-details-item');
    if(key==='request_reason'||key==='note')item.classList.add('request-details-item--wide');
    item.append(element('dt',caption),element('dd',display(record[key])));
    infoGrid.append(item);
  }
  information.append(infoGrid);
  main.append(information);

  const people=element('section',undefined,'request-details-section');
  people.append(element('h3','People Involved','request-details-section-heading'));
  const participants=element('dl',undefined,'request-details-grid');
  for(const [caption,key] of [['Library User','requester'],['Volunteer','volunteer']]){
    const item=element('div',undefined,'request-details-person');
    const symbol=element('span',key==='requester'?'LU':'VO','request-details-person-avatar');
    symbol.setAttribute('aria-hidden','true');
    const copy=element('div',undefined,'request-details-person-copy');
    copy.append(element('dt',caption),element('dd',display(record[key])));
    item.append(symbol,copy);
    participants.append(item);
  }
  people.append(participants);
  main.append(people);
  return main;
}
// User-directory display helpers: values come from existing Admin API rows.
function adminMemberName(row) {
  const name=[row.first_name,row.last_name].filter(value=>value!=null&&String(value).trim()).map(value=>String(value).trim()).join(' ');
  return name||String(row.username||'Member');
}
function adminMemberAvatar(row) {
  const initials=[row.first_name,row.last_name]
    .filter(value=>value!=null&&String(value).trim())
    .slice(0,2).map(value=>String(value).trim().charAt(0).toLocaleUpperCase()).join('');
  const avatar=element('span',initials||String(row.username||'M').charAt(0).toLocaleUpperCase(),'admin-member-avatar');
  avatar.dataset.role=String(row.role||'').toLowerCase().replace(/\s+/g,'-');
  avatar.setAttribute('aria-hidden','true');
  return avatar;
}
function adminUserActionIcon(kind) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('focusable','false');
  svg.classList.add('admin-member-action-icon');
  const ns='http://www.w3.org/2000/svg';
  const paths={
    view:'M2 12s3.7-6.5 10-6.5S22 12 22 12s-3.7 6.5-10 6.5S2 12 2 12Z',
    edit:'M12 20h9M16.5 4.5a2.12 2.12 0 0 1 3 3L9 18l-4 1 1-4 10.5-10.5Z',
    remove:'M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3',
  };
  const path=document.createElementNS(ns,'path');path.setAttribute('d',paths[kind]||paths.view);svg.append(path);
  if(kind==='view'){
    const circle=document.createElementNS(ns,'circle');
    circle.setAttribute('cx','12');circle.setAttribute('cy','12');circle.setAttribute('r','2.25');svg.append(circle);
  }
  return svg;
}
function decorateAdminUserAction(button,kind,row) {
  button.className='admin-member-action admin-member-action--'+kind;
  button.prepend(adminUserActionIcon(kind));
  const name=adminMemberName(row);
  button.setAttribute('aria-label',(kind==='view'?'View details for ':kind==='edit'?'Edit ':'Remove ')+name);
  if(kind==='remove')button.title='Remove this membership (confirmation required)';
  return button;
}

/* Compact Admin Users actions. The menu lives above the scrollable table so
   it cannot be clipped by the horizontal-scroll container on mobile. */
function closeAdminMemberMenu({restoreFocus=false}={}) {
  const menu=activeAdminMemberMenu,trigger=activeAdminMemberTrigger;
  if(!menu)return;
  activeAdminMemberMenu=null;activeAdminMemberTrigger=null;
  menu.remove();
  if(trigger){
    trigger.setAttribute('aria-expanded','false');
    trigger.removeAttribute('aria-controls');
    if(restoreFocus && trigger.isConnected)trigger.focus({preventScroll:true});
  }
}
function openAdminMemberMenu(trigger,row) {
  if(activeAdminMemberMenu && activeAdminMemberTrigger===trigger){
    closeAdminMemberMenu({restoreFocus:true});
    return;
  }
  closeAdminMemberMenu();
  const name=adminMemberName(row);
  const menu=element('div',undefined,'admin-member-more-menu');
  menu.id='admin-member-more-menu';
  menu.setAttribute('role','menu');
  menu.setAttribute('aria-label','More actions for '+name);
  const item=(caption,kind,callback)=>{
    const button=action(caption,()=>{
      closeAdminMemberMenu();
      callback();
    },'admin-member-menu-item admin-member-menu-item--'+kind);
    button.setAttribute('role','menuitem');
    button.setAttribute('aria-label',caption+' '+name);
    button.prepend(adminUserActionIcon(kind));
    menu.append(button);
  };
  // Shared profiles keep the preexisting no-edit policy.
  if(row.library_count===1)item('Edit','edit',()=>openEditor('users',row));
  item('Remove','remove',()=>confirmRemoval('users',row));
  document.body.append(menu);
  const rect=trigger.getBoundingClientRect(),gap=8;
  const width=menu.offsetWidth,height=menu.offsetHeight;
  menu.style.left=Math.max(gap,Math.min(rect.right-width,innerWidth-width-gap))+'px';
  menu.style.top=(rect.bottom+gap+height<=innerHeight-gap
    ?rect.bottom+gap:Math.max(gap,rect.top-height-gap))+'px';
  activeAdminMemberMenu=menu;activeAdminMemberTrigger=trigger;
  trigger.setAttribute('aria-controls',menu.id);
  trigger.setAttribute('aria-expanded','true');
  menu.querySelector('button')?.focus({preventScroll:true});
}
document.addEventListener('pointerdown',(event)=>{
  if(activeAdminMemberMenu && !activeAdminMemberMenu.contains(event.target)
    && !activeAdminMemberTrigger?.contains(event.target))closeAdminMemberMenu();
});
document.addEventListener('focusin',(event)=>{
  if(activeAdminMemberMenu && !activeAdminMemberMenu.contains(event.target)
    && event.target!==activeAdminMemberTrigger)closeAdminMemberMenu();
});
document.addEventListener('keydown',(event)=>{
  if(!activeAdminMemberMenu)return;
  if(event.key==='Escape'){
    event.preventDefault();closeAdminMemberMenu({restoreFocus:true});return;
  }
  if(event.key==='Tab'){
    closeAdminMemberMenu({restoreFocus:true});return;
  }
  const items=[...activeAdminMemberMenu.querySelectorAll('[role="menuitem"]')];
  if(event.key==='ArrowDown'||event.key==='ArrowUp'){
    event.preventDefault();
    const index=items.indexOf(document.activeElement);
    const next=event.key==='ArrowDown'
      ?(index+1)%items.length:(index<0?items.length-1:(index+items.length-1)%items.length);
    items[next]?.focus({preventScroll:true});
  }else if(event.key==='Home'||event.key==='End'){
    event.preventDefault();
    items[event.key==='Home'?0:items.length-1]?.focus({preventScroll:true});
  }
});
document.addEventListener('scroll',()=>closeAdminMemberMenu(),true);
window.addEventListener('resize',()=>closeAdminMemberMenu());

// Display action errors in a modal the member can see even when scrolled to the bottom.
function showAdminMemberActionError(row,verb,error) {
  if(dialog.open)dialog.close();
  dialog.classList.add('admin-user-dialog');
  document.querySelector('#dialog-title').textContent=verb+' unavailable';
  const details=document.querySelector('#record-details');
  const message=element('p',error?.message||'This action could not be completed. No changes were saved.','form-error');
  message.setAttribute('role','alert');
  details.replaceChildren(
    element('p',verb+' for '+adminMemberName(row)+' could not be completed.','admin-user-dialog-intro'),
    message
  );
  dialog.showModal();
  document.querySelector('#close-dialog').focus();
}
function adminMemberDetails(record) {
  const wrapper=element('div',undefined,'admin-user-detail');
  wrapper.append(element('h3',adminMemberName(record),'admin-user-detail-name'));
  const fields=[
    ['Username','username'],['Role','role'],['Email address','email'],
    ['Phone number','phone'],['Street address','street'],
    ['Library','library'],['Membership number','membership_no']
  ];
  const list=element('dl',undefined,'detail-grid admin-user-detail-grid');
  for(const [caption,key] of fields){
    const item=element('div');
    const value=key==='role'?roleCaption(record[key]):
      key==='membership_no' && record.role==='Operator' && !record[key]?'Staff account':display(record[key]);
    item.append(element('dt',caption),element('dd',value));
    list.append(item);
  }
  wrapper.append(list);
  if(record.library_count>1)wrapper.append(info('This profile belongs to multiple libraries. The member manages shared personal details through their own profile.'));
  return wrapper;
}
function table(rows, columns, onView, rowActions) {
  const scroll = element('div', undefined, 'table-scroll');
  scroll.tabIndex = 0; scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', 'Data table');
  // Identifier columns stay internal even when a future table definition includes them.
  const visibleColumns=columns.filter(column=>!isInternalDetailId(column));
  const adminDirectory=identity?.role==='Admin' && currentPage()==='users' && visibleColumns.includes('member');
  const librarianServices=isLibrarian && currentPage()==='services';
  // Match only the actual Librarian directory table, not tables shown inside review dialogs.
  const librarianDirectory=isLibrarian && !librarianServices && pages[currentPage()]?.columns===columns;
  const volunteerDirectory=isVolunteer && pages[currentPage()]?.columns===columns;
  const libraryUserDirectory=isLibraryUser && pages[currentPage()]?.columns===columns;
  if(librarianServices){scroll.classList.add('librarian-services-scroll');scroll.setAttribute('aria-label','Services at your assigned library');}
  if(librarianDirectory){
    scroll.classList.add('librarian-records-scroll');
    scroll.setAttribute('aria-label',pages[currentPage()].title+' records');
  }
  if(volunteerDirectory){
    scroll.classList.add('volunteer-records-scroll');
    scroll.setAttribute('aria-label',pages[currentPage()].title+' records');
  }
  if(libraryUserDirectory){scroll.classList.add('library-user-records-scroll');scroll.setAttribute('aria-label',pages[currentPage()].title+' records');}
  if(adminDirectory) {
    scroll.classList.add('admin-members-scroll');
    scroll.setAttribute('aria-label','Registered library members');
  }
  const grid = element('table');
  if(adminDirectory)grid.classList.add('admin-members-table');
  if(librarianServices)grid.classList.add('librarian-services-table');
  if(librarianDirectory)grid.classList.add('librarian-records-table');
  if(volunteerDirectory)grid.classList.add('volunteer-records-table');
  if(libraryUserDirectory)grid.classList.add('library-user-records-table');
  const head = element('thead'); const heading = element('tr');
  for (const column of visibleColumns) { const cell = element('th', label(column)); cell.scope = 'col'; heading.append(cell); }
  if (onView || rowActions) { const cell = element('th', 'Actions'); cell.scope = 'col'; heading.append(cell); }
  head.append(heading); grid.append(head);
  const body = element('tbody');
  for (const row of rows) {
    const tr = element('tr');
    for (const column of visibleColumns) {
      const td = element('td');
      if(librarianServices && column==='service_name'){
        td.append(element('strong',display(row.service_name),'librarian-service-name'));
      } else if(librarianServices && column==='time_credit'){
        const amount=element('span',undefined,'librarian-service-credit');
        amount.append(element('strong',display(row.time_credit)),document.createTextNode(' credits'));
        td.append(amount);
      } else if(librarianDirectory && ['service_name','session_title','requester','first_name','volunteer'].includes(column)){
        td.append(element('strong',display(row[column]),'librarian-record-primary'));
      } else if(librarianDirectory && column==='membership_no'){
        td.append(element('span',display(row[column]),'librarian-record-membership'));
      } else if(librarianDirectory && ['credit_balance','credit_amount','time_credit'].includes(column)){
        td.append(element('strong',display(row[column]),'librarian-record-credit'));
      } else if(volunteerDirectory && ['service_name','session_title','requester','library_name'].includes(column)){
        td.append(element('strong',display(row[column]),'volunteer-record-primary'));
      } else if(volunteerDirectory && column==='membership_no'){
        td.append(element('span',display(row[column]),'volunteer-record-membership'));
      } else if(volunteerDirectory && ['credit_balance','credit_amount','time_credit'].includes(column)){
        td.append(element('strong',display(row[column]),'volunteer-record-credit'));
      } else if(libraryUserDirectory && ['service_name','session_title','library_name','volunteer'].includes(column)){
        td.append(element('strong',display(row[column]),'library-user-record-primary'));
      } else if(libraryUserDirectory && column==='attendance_status' && row[column]==='Present'){
        td.append(element('span','Present','library-user-attendance-present'));
      } else if(libraryUserDirectory && ['credit_balance','credit_amount','time_credit'].includes(column)){
        td.append(element('strong',display(row[column]),'library-user-record-credit'));
      } else if(libraryUserDirectory && column==='membership_no'){
        td.append(element('span',display(row[column]),'library-user-record-membership'));
      } else if(adminDirectory && column==='member'){
        const member=element('div',undefined,'admin-member-info');
        const text=element('div',undefined,'admin-member-details');
        text.append(element('strong',adminMemberName(row),'admin-member-fullname'));
        if(row.username!=null && String(row.username).trim())text.append(element('span','@'+String(row.username).trim(),'admin-member-username'));
        member.append(adminMemberAvatar(row),text);
        td.append(member);
      } else if(adminDirectory && column==='library'){
        const library=element('div',undefined,'admin-member-library');
        library.append(element('span',display(row.library),'admin-member-library-name'));
        td.append(library);
      } else if(adminDirectory && column==='membership_no'){
        const isStaff=String(row.role||'').toLowerCase()==='operator';
        td.append(element('span',
          row.membership_no!=null && String(row.membership_no).trim()?String(row.membership_no):isStaff?'Staff account':'—',
          row.membership_no!=null && String(row.membership_no).trim()?'admin-member-number':'admin-member-number admin-member-no-number'));
      } else if(identity?.role==='Admin' && adminPolishedPages.has(currentPage())
        && ['service_name','session_title','category_name'].includes(column)){
        td.classList.add('admin-highlight-cell');
        td.append(element('strong',display(row[column]),'admin-highlight-value'));
      } else if(identity?.role==='Admin' && adminPolishedPages.has(currentPage())
        && ['credit_balance','credit_amount','time_credit'].includes(column)){
        td.classList.add('admin-number-cell');
        td.append(element('strong',display(row[column]),'admin-number-value'));
      } else if (column === 'status_name' && row[column]) {
        const badge = element('span', displayStatus(row), 'badge'); badge.dataset.status = String(row[column]).trim().toLowerCase(); td.append(badge);
      } else if (column==='role' && identity?.role==='Admin' && currentPage()==='users') {
        const badge=element('span',roleCaption(row[column]),'admin-user-role');
        badge.dataset.role=String(row[column]||'').toLowerCase().replace(/\s+/g,'-');
        td.append(badge);
      } else td.textContent = display(column === 'role' ? roleCaption(row[column]) : row[column]);
      tr.append(td);
    }
    if (onView || rowActions) {
      const td = element('td'); td.className='row-actions';
      const actions=adminDirectory?element('div',undefined,'admin-member-actions')
        :librarianServices?element('div',undefined,'librarian-service-actions')
        :librarianDirectory?element('div',undefined,'librarian-record-actions')
        :volunteerDirectory?element('div',undefined,'volunteer-record-actions')
        :libraryUserDirectory?element('div',undefined,'library-user-record-actions'):td;
      if(librarianDirectory){
        td.classList.add('librarian-record-actions-cell');
        actions.setAttribute('role','group');
        actions.setAttribute('aria-label','Actions for '+display(row.service_name||row.session_title||row.requester||row.volunteer||row.first_name||'selected record'));
      }
      if(libraryUserDirectory){
        td.classList.add('library-user-record-actions-cell');
        actions.setAttribute('role','group');
        actions.setAttribute('aria-label','Actions for '+display(row.service_name||row.session_title||row.library_name||'selected record'));
      }
      if(volunteerDirectory){
        td.classList.add('volunteer-record-actions-cell');
        actions.setAttribute('role','group');
        actions.setAttribute('aria-label','Actions for '+display(row.service_name||row.session_title||row.requester||row.library_name||'selected record'));
      }
      if(librarianServices){
        td.classList.add('librarian-service-actions-cell');
        actions.setAttribute('role','group');
        actions.setAttribute('aria-label','Actions for '+display(row.service_name));
      }
      if(adminDirectory){
        td.classList.add('admin-users-actions-cell');
        actions.setAttribute('role','group');
        actions.setAttribute('aria-label','Actions for '+adminMemberName(row));
      }
      if(onView){
        const button = element('button', 'View', 'text-button');button.type='button';
        button.setAttribute('aria-label', 'View details for '+display(row.service_name||row.session_title||row.requester||row.volunteer||row.first_name||'selected record'));
        button.addEventListener('click', async () => {
          button.disabled = true;
          try { await onView(row); } catch (error) { if(adminDirectory)showAdminMemberActionError(row,'View',error); else notification.textContent = error.message; }
          finally { button.disabled = false; }
        });
        if(libraryUserDirectory){
          button.classList.add('library-user-record-action','library-user-record-action--view');
          button.prepend(adminUserActionIcon('view'));
        }
        if(adminDirectory)decorateAdminUserAction(button,'view',row);
        if(librarianDirectory){
          button.classList.add('librarian-record-action','librarian-record-action--view');
          button.setAttribute('aria-label','View details for '+display(row.service_name||row.session_title||row.requester||row.volunteer||row.first_name||'selected record'));
          button.prepend(adminUserActionIcon('view'));
        }
        if(volunteerDirectory){
          button.classList.add('volunteer-record-action');
          button.prepend(adminUserActionIcon('view'));
        }
        if(librarianServices){
          button.classList.add('librarian-service-action','librarian-service-view');
          button.setAttribute('aria-label','View details for '+display(row.service_name));
          button.prepend(adminUserActionIcon('view'));
        }
        actions.append(button);
      }
      if (rowActions) rowActions(actions,row);
      if(librarianDirectory){
        // Existing buttons and links keep their original click handlers and destinations.
        for(const control of actions.querySelectorAll('button, a')){
          control.classList.add('librarian-record-action');
          const caption=String(control.textContent||'').trim().toLowerCase();
          if(caption.includes('credit'))control.classList.add('librarian-record-action--credit');
          else if(caption.includes('complete'))control.classList.add('librarian-record-action--complete');
          else if(caption.includes('meeting') || caption.includes('join'))control.classList.add('librarian-record-action--meeting');
        }
      }
      if(volunteerDirectory){
        for(const button of actions.querySelectorAll('button,a')){
          button.classList.add('volunteer-record-action');
          const caption=(button.textContent||'').trim().toLowerCase();
          if(caption==='approve')button.classList.add('volunteer-record-action--approve');
          if(caption==='reject')button.classList.add('volunteer-record-action--reject');
        }
      }
      // Every directory renders controls inside its role-specific wrapper.
      // Omitting Library User here left View and Join actions in a detached
      // element, producing an empty Actions column despite valid API data.
      if(adminDirectory||librarianServices||librarianDirectory||
         volunteerDirectory||libraryUserDirectory)td.append(actions);
      if(identity?.role==='Admin' && adminPolishedPages.has(currentPage())) {
        td.classList.add('admin-polished-actions');
        for(const view of td.querySelectorAll('button')) {
          if(view.textContent==='View') {
            view.classList.add('admin-action-view');
            view.prepend(adminUserActionIcon('view'));
          }
        }
      }
      tr.append(td);
    }
    body.append(tr);
  }
  grid.append(body); scroll.append(grid); return scroll;
}
function panel(heading) { const item = element('section', undefined, 'panel'); item.append(element('h2', heading)); return item; }
function info(text) { return element('div', text, 'notice info'); }
function addSelect(form, caption, name, values, value) {
  const wrapper = element('div'); const id = `filter-${name}`; const fieldLabel = element('label', caption); fieldLabel.htmlFor = id;
  const select = element('select'); select.id = id; select.name = name;
  select.add(new Option(`All ${caption.toLowerCase()}`, ''));
  for (const choice of values) select.add(new Option(roleCaption(choice), choice));
  select.value = value || ''; wrapper.append(fieldLabel, select); form.append(wrapper);
}
// Visible role tabs replace the Admin Users dropdown without changing backend role values.
function appendAdminRoleTabs(form, options, searchInput) {
  const wrapper=element('div',undefined,'admin-role-filter');
  const heading=element('span','Roles','admin-role-filter-label');
  const tabs=element('div',undefined,'admin-role-tabs');
  tabs.setAttribute('role','group');
  tabs.setAttribute('aria-label','Filter members by role');
  const choices=[
    ['All Users',''],
    ['Library Users','Library User'],
    ['Volunteers','Volunteer'],
    ['Librarians','Operator'],
  ];
  for(const [caption,role] of choices){
    const tab=element('button',caption,'admin-role-tab');
    tab.type='button';
    tab.setAttribute('aria-pressed',String((options.role||'')===role));
    tab.addEventListener('click',()=>{
      if((options.role||'')===role)return;
      // Preserve what has been typed in Search when changing a role tab.
      state.set('users',{...options,search:searchInput.value,role,page:1});
      render();
    });
    tabs.append(tab);
  }
  const selectedRole=element('input');
  selectedRole.type='hidden';
  selectedRole.name='role';
  selectedRole.value=options.role||'';
  wrapper.append(heading,tabs,selectedRole);
  form.append(wrapper);
}
async function filters(page, options) {
  const form = element('form', undefined, 'filters');
  const search = element('div', undefined, 'search-field');
  const fieldLabel = element('label', 'Search'); fieldLabel.htmlFor = 'search';
  const input = element('input'); input.id = 'search'; input.name = 'search'; input.type = 'search'; input.maxLength = 100; input.value = options.search || ''; input.placeholder = identity?.role==='Admin' && ['manage-locations','manage-cities'].includes(page)
    ? `Search ${page==='manage-cities'?'cities':'locations'}…`
    : `Search ${pages[page].title.toLowerCase()}…`;
  search.append(fieldLabel, input); form.append(search);
  if(identity?.role==='Admin' && page==='users') appendAdminRoleTabs(form,options,input);
  else if (['users','balances'].includes(pages[page].resource || page)) addSelect(form, 'Roles', 'role', ['Library User','Volunteer','Operator'].filter((role) => page !== 'balances' || role !== 'Operator'), options.role);
  if(isLibraryUser && page==='services'){
    const wrapper=element('div'),caption=element('label','Category');caption.htmlFor='filter-categoryId';
    const select=element('select');select.id='filter-categoryId';select.name='categoryId';select.add(new Option('All categories',''));
    for(const option of await optionsFor('categories'))select.add(new Option(option.label,option.value));select.value=options.categoryId || '';
    wrapper.append(caption,select);form.append(wrapper);
  }
  if (!(isLibraryUser && page==='services') && ['services','requests','sessions','transactions'].includes(pages[page].resource || page)) {
    const field = element('div'); const statusLabel = element('label', isLibrarian && page==='services'?'Status':'Status name'); statusLabel.htmlFor = 'status';
    if(isLibrarian && page==='services'){
      // Use actual service status names for the existing server-side exact-name filter.
      const status=element('select');
      status.id='status';status.name='status';status.className='librarian-service-status-select';
      const choices=['Awaiting Response','Approved','Rejected','Pending'];
      status.add(new Option('All statuses',''));
      for(const name of choices)status.add(new Option(name,name));
      // Keep an existing selection visible if this installation has an additional status.
      if(options.status&&!choices.includes(options.status))status.add(new Option(options.status,options.status));
      status.value=options.status||'';
      field.classList.add('librarian-service-status-filter');
      field.append(statusLabel,status);
    }else{
      const status = element('input'); status.id = 'status'; status.name = 'status'; status.placeholder = 'Any status'; status.maxLength = 100; status.value = options.status || '';
      field.append(statusLabel,status);
    }
    form.append(field);
  }
  if((pages[page].resource||page)==='sessions')for(const [name,caption] of [['dateFrom','From date'],['dateTo','To date']]){
    const wrapper=element('div'),label=element('label',caption),input=element('input');
    label.htmlFor='filter-'+name;input.id=label.htmlFor;input.type='date';input.name=name;input.value=options[name]||'';
    wrapper.append(label,input);form.append(wrapper);
  }
  const submit = element('button', 'Search'); submit.type = 'submit';
  const reset = element('button', 'Reset', 'secondary'); reset.type = 'button';
  form.append(submit, reset);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(form));
    state.set(page, { ...data, page: 1 }); render();
  });
  reset.addEventListener('click', () => { state.set(page, { page: 1 }); render(); });
  return form;
}
async function requestVolunteers(rows) {
  const ids=[...new Set(rows.filter((row)=>!row.volunteer && Number.isInteger(row.service_id)).map((row)=>row.service_id))];
  const volunteers=new Map(); let cursor=0;
  await Promise.all(Array.from({length:Math.min(4,ids.length)},async()=>{
    while(cursor<ids.length){
      const id=ids[cursor++];
      try { const {record}=await api(`services/${encodeURIComponent(id)}`); volunteers.set(id,record.volunteer); }
      catch(error) { if(error.status!==404) throw error; }
    }
  }));
  return rows.map((row)=>({...row,volunteer:row.volunteer || volunteers.get(row.service_id) || null}));
}
// Two visible management tabs keep both shared reference lists in one Locations menu.
function adminLocationNavigation(page) {
  const navigation=element('nav',undefined,'admin-location-tabs');
  navigation.setAttribute('aria-label','Location management views');
  for(const [name,destination] of [['Locations','manage-locations'],['Cities','manage-cities']]){
    const link=element('a',name,'admin-location-tab');
    link.href='#'+destination;
    if(page===destination)link.setAttribute('aria-current','page');
    navigation.append(link);
  }
  return navigation;
}

const adminPolishedPages=new Set([
  'manage-categories','categories','services','requests','sessions','balances','transactions',
  'reports','profile','add-user','register-member','manage-library','edit-profile','change-password'
]);
const adminDirectoryTitles={
  'manage-categories':['Service Categories','Learning and volunteer service categories used throughout the system.','Categories Directory'],
  'categories':['Service Categories','Learning and volunteer service categories used throughout the system.','Categories Directory'],
  services:['Monitor Services','View services offered by volunteers at your assigned library. Librarians manage approval decisions.','Service Directory'],
  requests:['Monitor Service Requests','Review learning support requests in your library. Volunteers handle request decisions.','Service Request Directory'],
  sessions:['Monitor Sessions','View scheduled and completed learning sessions. Linked requests do not confirm attendance.','Session Directory'],
  balances:['View Credit Balances','Review current library membership credit balances. Balances cannot be adjusted here.','Credit Balance Directory'],
  transactions:['View Transactions','Review recorded time-credit transactions associated with your library.','Transaction History'],
};
function decorateAdminDirectoryPanel(box,page,data) {
  const text=adminDirectoryTitles[page];
  if(!text)return;
  box.classList.add('admin-directory-panel');
  const heading=box.querySelector('h2');
  if(!heading)return;
  const header=element('div',undefined,'admin-directory-panel-header');
  heading.textContent=text[2];
  heading.replaceWith(header);
  const total=element('span',new Intl.NumberFormat().format(data.total)+' '+(data.total===1?'record':'records'),'admin-directory-total');
  header.append(heading,total);
  box.append(element('p',text[1],'admin-directory-panel-description'));
}
function adminProfileOverview(data) {
  const card=panel('Account Details');
  card.classList.add('admin-profile-panel');
  const avatar=element('span',undefined,'admin-profile-avatar');
  const first=String(data.first_name||'').trim();
  const last=String(data.last_name||'').trim();
  avatar.textContent=[first,last].filter(Boolean).map(value=>value.charAt(0).toUpperCase()).join('')||'A';
  avatar.setAttribute('aria-hidden','true');
  const overview=element('div',undefined,'admin-profile-overview');
  const names=element('div',undefined,'admin-profile-person');
  names.append(element('p','ADMINISTRATOR ACCOUNT','admin-profile-overline'),
    element('h3',[first,last].filter(Boolean).join(' ')||display(data.username),'admin-profile-name'));
  names.append(element('p','@'+display(data.username),'admin-profile-username'));
  overview.append(avatar,names);
  card.append(overview);

  const details=element('dl',undefined,'admin-profile-grid');
  const properties=[
    ['Username','username'],['Role','role'],['Email Address','email'],
    ['Contact Number','phone'],['Street Address','street'],
    ['Location','location_name'],['City','city_name']
  ];
  for(const [caption,key] of properties){
    const item=element('div',undefined,'admin-profile-detail');
    const value=key==='role'?roleCaption(data[key]):display(data[key]);
    item.append(element('dt',caption),element('dd',value));details.append(item);
  }
  const library=element('div',undefined,'admin-profile-detail');
  library.append(element('dt','Assigned Library'),element('dd',display(identity.libraries?.[0]?.library_name)));
  details.append(library);
  card.append(details);
  const tip=element('p','Use Edit Profile to update your details, or Change Password to protect your account.','admin-profile-note');
  card.append(tip);
  return card;
}
// A focused list header for the Librarian's authorized, library-scoped records.
function librarianListIntro(box,page,data) {
  const details={
    services:['Service Directory','Review offered services and pending Librarian decisions.'],
    requests:['Service Requests','Follow service requests without changing Volunteer decisions.'],
    sessions:['Online Session Register','Monitor scheduled and completed learning sessions.'],
    'process-transactions':['Attendance & Credit Review','Select an eligible completed session to review verified attendance and credits.'],
    members:['Library Users','Registered Library Users at your assigned library.'],
    volunteers:['Registered Volunteers','Volunteers registered at your assigned library.'],
    transactions:['Time-Credit History','Read-only Earned and Spent transactions for your library.']
  };
  if(!isLibrarian||!Object.hasOwn(details,page))return;
  box.classList.add('librarian-directory-panel');
  const header=element('div',undefined,'librarian-directory-header');
  const heading=box.querySelector('h2');
  if(!heading)return;
  heading.textContent=details[page][0];
  heading.replaceWith(header);
  const total=element('span',new Intl.NumberFormat().format(data.total)+' '+(data.total===1?'record':'records'),'librarian-record-count');
  header.append(heading,total);
  box.append(element('p',details[page][1],'librarian-directory-description'));
}
function librarianProfileOverview(data) {
  const card=panel('Librarian Account');
  card.classList.add('librarian-profile-panel');
  const top=element('div',undefined,'librarian-profile-overview');
  const avatar=element('span',undefined,'librarian-profile-avatar');
  const first=String(data.first_name||'').trim();
  const last=String(data.last_name||'').trim();
  avatar.textContent=[first,last].filter(Boolean).map(name=>name.charAt(0).toLocaleUpperCase()).join('')||'L';
  avatar.setAttribute('aria-hidden','true');
  const caption=element('div');
  caption.append(element('p','LIBRARIAN ACCOUNT','librarian-profile-overline'),
    element('h3',[first,last].filter(Boolean).join(' ')||display(data.username),'librarian-profile-name'));
  caption.append(element('p','@'+display(data.username),'librarian-profile-username'));
  top.append(avatar,caption);
  card.append(top);
  const grid=element('dl',undefined,'librarian-profile-grid');
  const columns=[['Username','username'],['Role','role'],['Email','email'],['Phone','phone'],['Street','street'],['Location','location_name'],['City','city_name']];
  for(const [title,key] of columns){
    const item=element('div',undefined,'librarian-profile-detail');
    item.append(element('dt',title),element('dd',key==='role'?roleCaption(data[key]):display(data[key])));
    grid.append(item);
  }
  const library=element('div',undefined,'librarian-profile-detail');
  library.append(element('dt','Assigned Library'),element('dd',display(identity.libraries?.[0]?.library_name)));
  grid.append(library);
  card.append(grid);
  const hint=element('p','Edit Profile and Change Password are available above. Your assigned library is protected.','librarian-profile-note');
  card.append(hint);
  return card;
}
async function renderList(page, run) {
  const options = state.get(page) || {page:1};
  const params = new URLSearchParams(Object.entries(options).filter(([,value]) => value !== ''));
  const resource=pages[page].resource || page;
  const data = await api(`${resource}?${params}`);
  if (resource === 'requests' && !isVolunteer && !isLibraryUser) data.rows = await requestVolunteers(data.rows);
  const listFilters=data.available ? await filters(page,options) : null;
  if (run !== generation) return;
  content.replaceChildren();
  if (isLibraryUser && page==='services') content.append(libraryUserBrowseBanner());
  if (pages[page].global) content.append(info('Global reference data — these records are shared by every library.'));
  if (!data.available) { content.append(info(data.reason)); return; }
  // Non-dashboard pages are focused on their records; overview metrics stay on dashboards.
  const box = panel(pages[page].title);
  if(isLibraryUser && page==='services')box.classList.add('library-user-services-panel');
  librarianListIntro(box,page,data);
  if(isLibraryUser && page!=='services')libraryUserListIntro(box,page,data);
  if(identity?.role==='Admin' && adminDirectoryTitles[page])decorateAdminDirectoryPanel(box,page,data);
  if(isVolunteer)volunteerListIntro(box,page,data);
  if(identity?.role==='Admin' && ['manage-locations','manage-cities'].includes(page)){
    box.classList.add('admin-locations-panel');
    const heading=box.querySelector('h2');
    heading.textContent=page==='manage-cities'?'Cities Directory':'Locations Directory';
    const header=element('div',undefined,'admin-locations-panel-header');
    const count=element('span',new Intl.NumberFormat().format(data.total)+' '+(data.total===1?'record':'records'),'admin-locations-total');
    heading.replaceWith(header);
    header.append(heading,count);
    box.append(element('p',page==='manage-cities'
      ? 'Review cities used by library locations, or add a new city.'
      : 'Review locations and their associated cities, or add a new location.','admin-locations-panel-description'));
    box.append(adminLocationNavigation(page));
  }
  if(identity?.role==='Admin' && page==='users'){
    box.classList.add('admin-users-panel');
    const heading=box.querySelector('h2');
    heading.textContent='Registered Members';
    const header=element('div',undefined,'admin-users-panel-header');
    heading.replaceWith(header);
    const count=element('span',new Intl.NumberFormat().format(data.total)+' '+(data.total===1?'member':'members'),'admin-users-total');
    header.append(heading,count);
    box.append(element('p','Search your library members, review their details, or choose an action.','admin-users-panel-description'));
  }
  box.append(listFilters);
  if (!data.rows.length) box.append(element('p',
    options.search || options.status || options.role || options.categoryId
      ? 'No records match these filters.'
      : isLibraryUser && page === 'joined-sessions'
        ? 'No confirmed attendance yet. Sessions appear here only after a Librarian marks you Present.'
        : isLibrarian && resource === 'members'
          ? 'No Library Users are registered at your assigned library.'
          : 'No records to display.',
    'empty'));
  else if (isLibraryUser && page==='services') box.append(libraryUserServiceCards(data.rows));
  else box.append(table(page === 'users' ? data.rows.map((row) => ({ ...row, library: identity.libraries[0].library_name })) : data.rows, pages[page].columns, pages[page].detail ? async (row) => {
    const detail = await api(`${resource}/${row.id}`);
    if (resource === 'requests' && !isVolunteer && !isLibraryUser) [detail.record] = await requestVolunteers([detail.record]);
    const isRequestDetails=resource==='requests';
    dialog.classList.toggle('request-details-dialog',isRequestDetails);
    document.querySelector('#dialog-title').textContent=isRequestDetails
      ? 'Request Details' : pages[page].title+' · Details';
    const details = document.querySelector('#record-details'); details.replaceChildren();
    if(page==='users' && identity.role==='Admin'){
      dialog.classList.add('admin-user-dialog');
      details.append(adminMemberDetails({...detail.record,library:identity.libraries[0].library_name}));
      document.querySelector('#dialog-title').textContent='Member details';
    }else{
      if(page==='users')details.append(info(detail.record.library_count > 1 ? 'This person belongs to multiple libraries. Global personal details must not be silently changed by one library.' : 'Only this library’s membership can be removed; global account records and history are preserved.'));
      details.append(isRequestDetails?requestDetails(detail.record):detailGrid(detail.record));
    }
    if(resource==='sessions'){
      appendSessionLinks(details,detail.record);
      if(isLibrarian&&detail.record.can_complete===true)
        details.append(action('Complete Session',()=>{dialog.close();confirmSessionCompletion(detail.record);},'text-button'));
    }
    dialog.showModal();
  } : null, resource==='sessions' ? sessionRowActions : isLibraryUser && resource === 'services' ? serviceRequestActions : isVolunteer && resource === 'requests' ? requestDecisionActions : isLibrarian && resource === 'services' ? decisionActions : page === 'users' || pages[page].manage ? (td,row) => managementActions(td,resource,row) : null));
  const pagination = element('div', undefined, 'pagination');
  pagination.append(element('span', `${data.total} record${data.total === 1 ? '' : 's'} · page ${data.page} of ${Math.max(1, Math.ceil(data.total / data.pageSize))}`));
  const controls = element('div');
  const previous = element('button', 'Previous', 'secondary'); previous.disabled = data.page <= 1;
  const next = element('button', 'Next', 'secondary'); next.disabled = data.page * data.pageSize >= data.total;
  previous.addEventListener('click', () => { state.set(page, { ...options, page: data.page - 1 }); render(); });
  next.addEventListener('click', () => { state.set(page, { ...options, page: data.page + 1 }); render(); });
  controls.append(previous, next); pagination.append(controls); box.append(pagination); content.append(box);
  // Session eligibility is based on server time, not when the table first
  // loaded. Refresh while an eligible window can open or close; navigation
  // increments generation so an old page never re-renders itself.
  if(isLibraryUser&&page==='sessions'&&data.rows.some(row=>
    row.join_state==='upcoming'||row.join_state==='open')) {
    setTimeout(()=>{if(run===generation&&currentPage()==='sessions')render();},30000);
  }
}
// Presentation-only dashboard components. All statistics are from existing, scoped APIs.
function dashboardMetricIcon(iconName) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.classList.add('role-metric-svg');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('aria-hidden','true');
  svg.setAttribute('focusable','false');
  const use=document.createElementNS('http://www.w3.org/2000/svg','use');
  use.setAttribute('href','/library-icons.svg#'+iconName);
  svg.append(use);
  return svg;
}
function dashboardOverview(label,explanation) {
  const section=element('div',undefined,'role-dashboard-overview');
  const heading=element('div');
  heading.append(element('p','YOUR ACTIVITY','role-dashboard-overline'),element('h2',label));
  section.append(heading,element('p',explanation,'role-dashboard-explanation'));
  return section;
}
function dashboardMetricGrid(counts, cards) {
  const grid=element('div',undefined,'stats role-dashboard-stats');
  for(const [key,caption,page,status,icon,note,tone] of cards) {
    const card=element('a',undefined,'stat stat-link role-dashboard-metric');
    card.href='#'+page;
    card.dataset.tone=tone||'teal';
    const head=element('div',undefined,'role-dashboard-metric-head');
    const iconBox=element('span',undefined,'role-dashboard-metric-icon');
    iconBox.append(dashboardMetricIcon(icon));
    head.append(element('span',caption,'stat-label'),iconBox);
    const value=counts[key]==null?'Unavailable':new Intl.NumberFormat().format(counts[key]);
    card.append(head,element('strong',value,'stat-value'),element('span',note,'role-dashboard-metric-note'));
    card.addEventListener('click',()=>{
      state.set(page,{page:1,...(status?{status}:{})});
      if(currentPage()===page)render();
    });
    grid.append(card);
  }
  return grid;
}
function dashboardWorkflow(title,description,steps) {
  const section=element('section',undefined,'role-dashboard-workflow');
  const intro=element('div',undefined,'role-dashboard-workflow-intro');
  intro.append(element('h2',title),element('p',description));
  section.append(intro);
  const list=element('ol',undefined,'role-dashboard-steps');
  for(const [index,name] of steps.entries()) {
    const step=element('li',undefined,'role-dashboard-step');
    step.append(element('span',String(index+1).padStart(2,'0'),'role-dashboard-step-number'),element('span',name,'role-dashboard-step-title'));
    list.append(step);
  }
  section.append(list);
  return section;
}
function dashboardPanelLink(label,page) {
  const link=element('a',label,'role-dashboard-panel-link');
  link.href='#'+page;
  return link;
}
function dashboardCreditPanel(accounts,role) {
  const balances=panel('My Time Credits');
  balances.classList.add('role-dashboard-balance-panel');
  const description=role==='Library User'
    ?'Balances are separate for each library. Credits are spent only after confirmed attendance and processing.'
    :'Balances are separate for each registered library.';
  balances.append(element('p',description,'role-dashboard-panel-note'));
  if(accounts?.length) {
    const list=element('div',undefined,'role-dashboard-accounts');
    for(const account of accounts) {
      const row=element('div',undefined,'role-dashboard-account');
      const info=element('div',undefined,'role-dashboard-account-meta');
      info.append(element('strong',display(account.library_name)),element('span','Membership: '+display(account.membership_no)));
      const amount=element('div',undefined,'role-dashboard-account-value');
      amount.append(element('strong',display(account.credit_balance)),element('span','credits'));
      row.append(info,amount);
      list.append(row);
    }
    balances.append(list);
  } else balances.append(element('p','No balances recorded in this library scope.','empty'));
  balances.append(dashboardPanelLink('View transaction history','transactions'));
  return balances;
}
async function renderDashboard(run) {
  if(isLibraryUser)return renderLibraryUserDashboard(run);
  if(isVolunteer)return renderVolunteerDashboard(run);
  const data=await api('dashboard'); if(run!==generation)return;
  content.replaceChildren();

  const cards=isLibrarian?[
    ['total_services','Total Services','services',null,'services','Services offered at your library','blue'],
    ['approved_services','Approved Services','services','Approved','services','Ready for library users','teal'],
    ['pending_services','Pending Services','services','Pending','reports','Awaiting your review','amber'],
    ['total_members','Library Members','members',null,'users','Registered library users','blue'],
    ['total_volunteers','Volunteers','volunteers',null,'users','Registered volunteers','teal'],
    ['rejected_services','Rejected Services','services','Rejected','reports','Services not approved','slate'],
  ]:[
    ['library_users','Library Users','users',null,'users','Members at your library','blue'],
    ['volunteers','Volunteers','users',null,'users','Registered volunteers','teal'],
    ['operators','Librarians','users',null,'library','Library staff','slate'],
    ['approved_services','Approved Services','services',null,'services','Educational services available','teal'],
    ['pending_services','Pending Services','services',null,'reports','Awaiting Librarian decisions','amber'],
    ['service_requests','Service Requests','requests',null,'sessions','Learning support requested','blue'],
  ];
  const title=isLibrarian?'Library overview':'Library administration';
  const note=isLibrarian
    ?'Services, volunteers and members at your assigned library.'
    :'Members, services and requests at your assigned library.';
  content.append(dashboardOverview(title,note),dashboardMetricGrid(data.counts,cards));

  if(!data.sessionAvailability.available)content.append(info(data.sessionAvailability.reason));
  content.append(isLibrarian
    ?dashboardWorkflow('How library learning is managed',
      'The Librarian verifies participation before processing time credits.',
      ['Review services','Volunteers respond to requests','Monitor online sessions','Confirm attendance','Process time credits'])
    :dashboardWorkflow('How the system is managed',
      'Administrators manage their library and monitor activity; Librarians handle service approvals.',
      ['Register members','Manage library details','Maintain categories','Monitor services','View library reports']));

  const recent=panel('Recent Services');
  recent.classList.add('role-dashboard-recent-panel');
  recent.append(element('p','Latest services and their approval status.','role-dashboard-panel-note'));
  recent.append(data.recentServices.length
    ?table(data.recentServices,['service_name','created_at','status_name'])
    :element('p','No service activity is recorded for this library.','empty'));
  recent.append(dashboardPanelLink('View all services','services'));
  content.append(recent);
}
async function renderReports(run) {
  const report = await api('reports'); if (run !== generation) return;
  content.replaceChildren();
  const actions = document.querySelector('#page-actions');
  const download = element('a', 'Export CSV', 'button'); download.href = `/api/${isLibrarian ? 'operator' : 'admin'}/reports.csv`; download.download = 'library-reports.csv'; actions.append(download);
  if(isLibrarian){
    const intro=element('div',undefined,'librarian-report-intro');
    intro.append(element('p','LIBRARY ACTIVITY','librarian-report-kicker'),
      element('h2','Library Performance Reports'),
      element('p','Service approvals, requests and memberships for your assigned library.'));
    content.append(intro);
  }
  if(identity?.role==='Admin'){
    const intro=element('div',undefined,'admin-report-intro');
    intro.append(element('p','LIBRARY PERFORMANCE','admin-report-kicker'),
      element('h2','Library activity at a glance'),
      element('p','Explore summaries from your assigned library. Each section uses current database records.'));
    content.append(intro);
  }
  const selectWrapper = element('div',undefined,identity?.role==='Admin'?'admin-report-filter':isLibrarian?'librarian-report-filter':undefined);
  const selectLabel = element('label', 'Report section'); selectLabel.htmlFor = 'report-section';
  const select = element('select'); select.id = 'report-section'; select.add(new Option('All sections',''));
  const names = isLibrarian ? {servicesByStatus:'Services by status',pendingApprovals:'Pending approvals',requestsByStatus:'Requests by status',volunteersOffering:'Volunteers offering services',memberships:'Library memberships',sessionsByStatus:'Session reporting'} : { usersByRole: 'Members by role', servicesByStatus: 'Services by status', requestsByStatus: 'Requests by status', creditBalances: 'Membership credit balances', transactionsByType: 'Transaction credits by type', sessionsByStatus: 'Online sessions by status' };
  const grid = element('div', undefined, identity?.role==='Admin'?'report-grid admin-report-grid':isLibrarian?'report-grid librarian-report-grid':'report-grid');
  for (const [key, name] of Object.entries(names)) {
    select.add(new Option(name,key)); const box = panel(name); box.dataset.report = key;
    if(isLibrarian){
      box.classList.add('librarian-report-panel');
      const heading=box.querySelector('h2');
      const header=element('div',undefined,'librarian-report-panel-heading');
      const count=element('span',report[key]==null?'Unavailable'
        :report[key].length+' '+(report[key].length===1?'group':'groups'),'librarian-report-group-count');
      heading.replaceWith(header);
      header.append(heading,count);
    }
    if(identity?.role==='Admin'){
      box.classList.add('admin-report-panel');
      const rows=report[key];
      const heading=box.querySelector('h2');
      const header=element('div',undefined,'admin-report-panel-heading');
      heading.replaceWith(header);
      const count=element('span',rows==null?'Unavailable':rows.length+' '+(rows.length===1?'group':'groups'),'admin-report-group-count');
      header.append(heading,count);
    }
    const rows = report[key];
    if (rows === null) box.append(info(report.sessionAvailability.reason));
    else if (!rows?.length) box.append(element('p', 'No records in your library.', 'empty'));
    else box.append(table(key === 'usersByRole' ? rows.map((row)=>({...row,label:roleCaption(row.label)})) : rows, ['label', ...(key === 'creditBalances' ? ['memberships'] : []), ...(key === 'transactionsByType' ? ['transactions'] : []), 'value']));
    grid.append(box);
  }
  select.addEventListener('change', () => { for (const section of grid.children) section.hidden = Boolean(select.value && select.value !== section.dataset.report); });
  selectWrapper.append(selectLabel, select); content.append(selectWrapper, grid);
}
async function render() {
  if (!identity) return;
  closeAdminMemberMenu();
  const page = currentPage();
  if(page!=='process-transactions' && librarianCreditWizard.sessionId)creditWizardReset();
  const definition = pages[page]; if (!definition) { location.hash = 'dashboard'; return; }
  document.body.classList.toggle('librarian-dashboard', isLibrarian && page === 'dashboard');
  document.body.classList.toggle('librarian-services-page', isLibrarian && page==='services');
  document.body.classList.toggle('librarian-workspace-page', isLibrarian && page !== 'dashboard');
  document.body.classList.toggle('librarian-processing-page', isLibrarian && page === 'process-transactions');
  document.body.classList.toggle('volunteer-dashboard', isVolunteer && page === 'dashboard');
  document.body.classList.toggle('volunteer-workspace-page', isVolunteer && page !== 'dashboard');
  document.body.classList.toggle('volunteer-libraries-page', isVolunteer && page === 'libraries');
  document.body.classList.toggle('admin-dashboard', !isLibrarian && !isVolunteer && !isLibraryUser && page === 'dashboard');
  document.body.classList.toggle('library-user-dashboard', isLibraryUser && page === 'dashboard');
  document.body.classList.toggle('library-user-workspace-page', isLibraryUser && page !== 'dashboard');
  if(isLibraryUser)document.body.dataset.libraryUserPage=page;
  else delete document.body.dataset.libraryUserPage;
  document.body.classList.toggle('library-user-libraries-page', isLibraryUser && page === 'my-libraries');
  document.body.classList.toggle('library-user-services-page', isLibraryUser && page === 'services');
  document.body.classList.toggle('admin-library-page', identity.role==='Admin' && page==='library');
  document.body.classList.toggle('admin-users-page', identity.role==='Admin' && page==='users');
  document.body.classList.toggle('admin-locations-page', identity.role==='Admin' && ['manage-locations','manage-cities'].includes(page));
  const polishedAdminPage=identity.role==='Admin' && adminPolishedPages.has(page);
  document.body.classList.toggle('admin-polished-page',polishedAdminPage);
  if(polishedAdminPage)document.body.dataset.adminPage=page;
  else delete document.body.dataset.adminPage;
  const copy=identity.role==='Admin'?adminDirectoryTitles[page]:null;
  const run = ++generation;
  setNavigation(false);
  // Related Admin editor pages retain the correct highlighted parent menu.
  const adminAlias={
    'add-user':'users','register-member':'users',
    'manage-library':'library',
    'locations':'manage-locations','cities':'manage-locations','manage-cities':'manage-locations',
    'categories':'manage-categories',
    'edit-profile':'profile','change-password':'profile'
  };
  const menuPage=identity.role==='Admin'
    ?(adminAlias[page]||page)
    :(isLibrarian||isVolunteer||isLibraryUser)&&['edit-profile','change-password'].includes(page)
      ?'profile'
      :isVolunteer&&page==='create-group-session'
        ?'schedule-session'
        :page;
  for (const link of document.querySelectorAll('nav a')) {
    if (link.dataset.page === menuPage) {
      link.setAttribute('aria-current','page');
      const parent=link.closest('details');
      if(parent)parent.open=true;
    } else link.removeAttribute('aria-current');
  }
  for (const group of document.querySelectorAll('nav details')) {
    const active=Boolean(group.querySelector('[aria-current=page]'));
    group.classList.toggle('active',active);
    if((identity.role==='Admin'||isLibrarian||isVolunteer||isLibraryUser) && !active)group.open=false;
  }
  title.textContent = page === 'dashboard' ? `Welcome back, ${identity.first_name}` : copy?.[0]||definition.title;
  document.title = `${definition.title} · Library Learning`;
  document.querySelector('#breadcrumb-page').textContent = definition.title;
  document.querySelector('#page-description').textContent = copy?.[1]||definition.description;
  document.querySelector('#scope').textContent = isLibraryUser && page==='my-libraries' ? 'All registered libraries' : definition.global ? 'Global · shared by all libraries' : (isVolunteer || isLibraryUser) ? memberScopeLabel() : identity.libraries[0].library_name;
  document.querySelector('#page-actions').replaceChildren(); notification.textContent = flashMessage; notification.className = flashMessage ? 'success' : ''; flashMessage='';
  content.setAttribute('aria-busy','true'); content.replaceChildren(element('p','Loading records…','loading')); title.focus({ preventScroll: true });
  try {
    if (definition.form) await renderFormPage(page,run);
    else if (page === 'dashboard') await renderDashboard(run);
    else if (isVolunteer && page === 'libraries') await renderVolunteerLibraries(run);
    else if (isLibraryUser && page === 'my-libraries') await renderLibraryUserLibraries(run);
    else if (isLibrarian && page === 'process-transactions') await renderCreditProcessingWizard(run);
    else if (page === 'reports') await renderReports(run);
    else if (page === 'library' || page === 'profile') {
      const data = await api(page); if (run !== generation) return;
      if(page==='library' && identity.role==='Admin')content.replaceChildren(renderAdminLibraryDetails(data));
      else if(page==='profile' && identity.role==='Admin')content.replaceChildren(adminProfileOverview(data));
      else if(page==='profile' && isLibrarian)content.replaceChildren(librarianProfileOverview(data));
      else if(page==='profile' && isLibraryUser)content.replaceChildren(libraryUserProfileOverview(data));
      else if(page==='profile' && isVolunteer)content.replaceChildren(renderVolunteerProfileOverview(data));
      else { const box = panel(definition.title); box.append(detailGrid(data)); content.replaceChildren(box); }
    } else await renderList(page, run);
    if (run === generation) pageActions(page);
  } catch (error) {
    if (run !== generation) return;
    notification.textContent = error.message;
    const retry = element('button','Try again','secondary'); retry.addEventListener('click', render); content.replaceChildren(retry);
  } finally { if (run === generation) content.setAttribute('aria-busy','false'); }
}
async function logout() {
  const button = document.querySelector('#logout'); button.disabled = true;
  try {
    const response = await fetch('/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } });
    if (!response.ok) throw new Error('Logout failed. Reload the page and try again.');
    location.assign('/login');
  } catch (error) { notification.textContent = error.message; button.disabled = false; }
}
document.querySelector('#logout').addEventListener('click', logout);
window.addEventListener('hashchange', render);
(async () => {
  try {
    const response = await fetch('/api/session'); const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (!data.user) { location.assign('/login'); return; }
    if (!['Admin','Operator','Volunteer','Library User'].includes(data.user.role)) { location.assign(data.user.dashboard); return; }
    identity = data.user; csrfToken = data.csrfToken; configureWorkspace();
    document.querySelector('#sidebar-library').textContent = (isVolunteer || isLibraryUser) ? identity.libraries.map((library)=>library.library_name).join(' · ') : identity.libraries[0].library_name;
    document.querySelector('#logout').disabled = false;
    await render();
  } catch (error) { notification.textContent = error.message; content.replaceChildren(); content.setAttribute('aria-busy','false'); }
})();

function action(text,callback,className='secondary') {
  const button=element('button',text,className);button.type='button';button.addEventListener('click',callback);return button;
}
function pageActions(page) {
  const target=document.querySelector('#page-actions');
  const link=(text,destination)=>{const item=element('a',text,'button');item.href='#'+destination;target.append(item);};
  if(isLibraryUser){
    if(page==='requests')target.append(action('Refresh',render));
    if(page==='profile'){link('Edit profile','edit-profile');link('Change password','change-password');}
    // Keep the welcome banner uncluttered; library filtering remains on other Library User pages.
    if(!['dashboard','my-libraries'].includes(page))appendMemberLibraryFilter(page);
    return;
  }
  if(isVolunteer){
    if(page==='services')link('Offer Service','offer-service');
    if(page==='profile'){link('Edit profile','edit-profile');link('Change password','change-password');}
    // The memberships overview always shows all registered libraries.
    if(!['dashboard','libraries'].includes(page))appendMemberLibraryFilter(page);
    return;
  }
  if(page==='users'){link('Add user','add-user');link('Register existing member','register-member');}
  // Cities and Locations are both reachable using the tabs inside the management page.
  if(['cities','locations','categories'].includes(page))link('Manage',`manage-${page}`);
  if(pages[page].manage)target.append(action('Add '+({cities:'city',locations:'location',categories:'category'}[pages[page].resource]),()=>openEditor(pages[page].resource)));
  if(identity.role==='Admin' && page==='library'){
    const edit=element('a','Edit','button library-edit-action');
    edit.href='#manage-library';
    edit.setAttribute('aria-label','Edit library details');
    target.append(edit);
  }
  if(page==='profile'){link('Edit profile','edit-profile');link('Change password','change-password');}
}
async function refreshSession() {
  const response=await fetch('/api/session');const data=await response.json();
  if(!response.ok||!data.user){location.assign('/login');throw new Error('Please log in again.');}
  identity=data.user;csrfToken=data.csrfToken;
  if((isVolunteer || isLibraryUser) && memberLibraryId && !identity.libraries.some((library)=>String(library.library_id)===memberLibraryId))memberLibraryId='';
  document.querySelector('#sidebar-library').textContent=(isVolunteer || isLibraryUser) ? identity.libraries.map((library)=>library.library_name).join(' · ') : identity.libraries[0].library_name;
}
async function saved(message,destination) {
  if(dialog.open)dialog.close();
  await refreshSession();flashMessage=message;
  if(destination&&destination!==currentPage())location.hash=destination;
  else await render();
}
async function optionsFor(resource) {
  const rows=[];let page=1;
  while(true){const data=await api(`${resource}?page=${page}&pageSize=100`);rows.push(...data.rows);if(rows.length>=data.total)break;if(!data.rows.length)throw new Error('Reference options could not be loaded.');page++;}
  return rows.map((row)=>({value:row.id,label:resource==='categories'?row.category_name:resource==='cities'?row.city_name:`${row.location_name} — ${row.city_name || 'No city'}`}));
}
const personalFields=[
  {name:'first_name',label:'First name',max:100},{name:'last_name',label:'Last name',max:100},
  {name:'username',label:'Username',max:50},{name:'email',label:'Email',type:'email',max:100},
  {name:'phone',label:'Phone',type:'tel',max:15},{name:'location_id',label:'Location',lookup:'locations'},
  {name:'street',label:'Street',max:50},
];
const passwordFields=[{name:'password',label:'New password',type:'password',min:12,max:72,hint:'At least 12 characters, including a letter and a number. Maximum 72 UTF-8 bytes.'},{name:'confirm_password',label:'Confirm password',type:'password',min:12,max:72}];
async function buildForm(fields,values,onSubmit,onCancel,{global=false,warning,submitLabel='Save'}={}) {
  const form=element('form',undefined,'editor-form');
  if(global)form.append(info('Shared reference data: changes affect every library.'));
  if(warning)form.append(info(warning));
  const grid=element('div',undefined,'form-grid');
  for(const field of fields){
    const wrapper=element('div');const caption=element('label',field.label);const fieldId='edit-'+field.name;caption.htmlFor=fieldId;
    let input;
    if(field.checkboxGroup){input=element('fieldset');input.setAttribute('aria-label',field.label);input.tabIndex=-1;}
    else if(field.lookup||field.choices){input=element('select');input.add(new Option('Choose '+field.label.toLowerCase(),''));for(const option of(field.choices||await optionsFor(field.lookup)))input.add(new Option(option.label,option.value));}
    else if(field.type==='textarea')input=element('textarea');
    else {input=element('input');input.type=field.type||'text';}
    input.id=fieldId;input.name=field.name;input.required=!field.optional;
    if(field.type==='number'){input.min=field.min;input.max=field.max;input.step='1';}
    else {if(field.max)input.maxLength=field.max;if(field.min)input.minLength=field.min;}
    if(field.type==='password')input.autocomplete=field.name==='current_password'?'current-password':'new-password';
    if(field.type==='checkbox'){input.required=true;input.checked=false;}else input.value=values[field.name]??'';
    if(field.multiple){input.multiple=true;input.size=5;}
    wrapper.append(caption,input);if(field.hint)wrapper.append(element('p',field.hint,'field-hint'));grid.append(wrapper);
  }
  form.append(grid);
  const error=element('p',undefined,'form-error');error.setAttribute('role','alert');error.tabIndex=-1;
  const controls=element('div',undefined,'form-actions');const save=element('button',submitLabel);save.type='submit';
  const cancel=action('Cancel',onCancel);controls.append(cancel,save);form.append(error,controls);
  form.addEventListener('submit',async(event)=>{
    event.preventDefault();if(save.disabled || !form.reportValidity())return;
    const data=Object.fromEntries(new FormData(form));
    for(const field of fields.filter(f=>f.checkboxGroup))if(!new FormData(form).getAll(field.name).length){error.textContent='Select at least one approved request.';form.querySelector('#edit-'+field.name).focus();return;}
    for(const field of fields){if(field.multiple)data[field.name]=new FormData(form).getAll(field.name).map(value=>field.numeric?Number(value):value);else if(field.lookup || field.numeric)data[field.name]=Number(data[field.name]);if(field.type==='checkbox')data[field.name]=form.elements[field.name].checked;}
    if(data.password!==undefined&&data.password!==data.confirm_password){error.textContent='Passwords do not match.';return;}
    save.disabled=true;cancel.disabled=true;error.textContent='';
    if (dialog.contains(form)) { dialog.dataset.busy='true'; document.querySelector('#close-dialog').disabled=true; }
    try{await onSubmit(data);}catch(failure){error.textContent=failure.message;error.focus();}finally{save.disabled=false;cancel.disabled=false;dialog.dataset.busy='false';document.querySelector('#close-dialog').disabled=false;}
  });
  return form;
}
async function renderFormPage(page,run) {
  if(isVolunteer && ['schedule-session','create-group-session'].includes(page))return renderSessionPlanner(run);
  if(isVolunteer && page==='offer-service')return renderOfferingForm(run);
  let fields,values={},endpoint,method='PUT',destination;
  if(page==='add-user'){
    fields=[...personalFields,{name:'role',label:'Role',choices:['Library User','Volunteer','Operator'].map((role)=>({value:role,label:roleCaption(role)}))},...passwordFields];endpoint='users';method='POST';destination='users';
  }else if(page==='register-member'){
    fields=[{name:'username',label:'Exact existing username',max:50},{name:'email',label:'Confirmed account email',type:'email',max:100},{name:'role',label:'Membership role',choices:['Library User','Volunteer'].map((role)=>({value:role,label:roleCaption(role)}))},{name:'confirmed',label:'I have confirmed these identity details with the member',type:'checkbox'}];endpoint='users/register';method='POST';destination='users';
  }else if(page==='manage-library'){
    values=await api('library');fields=[{name:'library_name',label:'Library name',max:100},{name:'contact_no',label:'Contact number',type:'tel',max:10},{name:'email',label:'Email',type:'email',max:50},{name:'street',label:'Street',max:50},{name:'location_id',label:'Location',lookup:'locations'}];endpoint='library';destination='library';
  }else if(page==='edit-profile'){
    values=await api('profile');fields=personalFields;endpoint='profile';destination='profile';
  }else{
    fields=[{name:'current_password',label:'Current password',type:'password',max:72},...passwordFields];endpoint='profile/password';method='POST';destination='profile';
  }
  const form=await buildForm(fields,values,async(data)=>{
    const result=await api(endpoint,method,data);
    await saved(result.message||`Saved successfully${result.membership_no?' · '+result.membership_no:''}.`,destination);
  },()=>{location.hash=destination;},{warning:page==='register-member'?'Use details the member has supplied. There is no global directory search. Existing accounts, passwords and other-library balances will be preserved.':undefined});
  if(run!==generation)return;
  const box=panel(pages[page].title);
  if(isLibrarian && ['edit-profile','change-password'].includes(page)){
    box.classList.add('librarian-form-panel');
    box.querySelector('h2').after(element('p',
      page==='edit-profile'
        ? 'Update your contact details. Your Librarian role and assigned library remain protected.'
        : 'Use your current password to set a secure new password.',
      'librarian-form-intro'));
  }
  if(isVolunteer && ['edit-profile','change-password'].includes(page)) {
    box.classList.add('volunteer-form-panel');
    box.querySelector('h2').after(element('p',page==='edit-profile'
      ? 'Keep your personal details up to date. Your library memberships, role and balances remain protected.'
      : 'For your security, verify your current password before choosing a new one.','volunteer-form-intro'));
  }
  if(isLibraryUser && ['edit-profile','change-password'].includes(page)){
    box.classList.add('library-user-form-panel');
    box.querySelector('h2').after(element('p',page==='edit-profile'
      ?'Update your personal contact details. Your Library User role, library registrations and credit balances remain protected.'
      :'Use your current password to set a secure new password.','library-user-form-intro'));
  }
  if(identity?.role==='Admin' && adminPolishedPages.has(page)) {
    box.classList.add('admin-form-panel');
    const notes={
      'add-user':'Provide the member’s information and choose the correct role for your assigned library.',
      'register-member':'Register an existing account at your library using their verified details.',
      'manage-library':'Update only your assigned library’s contact and location information.',
      'edit-profile':'Edit your personal details. Your Administrator role and assigned library stay unchanged.',
      'change-password':'Protect your account using your current password and a strong new password.',
    };
    if(notes[page])box.querySelector('h2').after(element('p',notes[page],'admin-form-intro'));
  }
  box.append(form);content.replaceChildren(box);
}
async function openEditor(resource,row) {
  const request=++editorRequest, requestedPage=currentPage();
  try{
    let values=row?(await api(`${resource}/${row.id}`)).record:{};
    if(resource==='users'&&values.library_count!==1)throw new Error('Shared profiles cannot be edited by one library.');
    let fields=personalFields;
    if(resource==='cities')fields=[{name:'city_name',label:'City name',max:50}];
    if(resource==='locations')fields=[{name:'location_name',label:'Location name',max:50},{name:'city_id',label:'City',lookup:'cities'}];
    if(resource==='categories')fields=[{name:'category_name',label:'Category name',max:155},{name:'description',label:'Description',type:'textarea',max:1050,optional:true}];
    const form=await buildForm(fields,values,async(data)=>{
      await api(resource+(row?'/'+row.id:''),row?'PUT':'POST',data);await saved('Changes saved successfully.');
    },()=>dialog.close(),{global:resource!=='users'});
    if(request!==editorRequest || requestedPage!==currentPage())return;
    const itemName=resource==='users'?'User':resource==='cities'?'City':resource==='locations'?'Location':'Category';
    document.querySelector('#dialog-title').textContent=(row?'Edit ':'Add ')+itemName;
    if(resource==='users' && row && identity?.role==='Admin'){
      dialog.classList.add('admin-user-dialog');
      form.prepend(element('p','Editing '+adminMemberName(row)+' at '+identity.libraries[0].library_name+'. Their role, membership and credits are protected.','admin-user-dialog-intro'));
    }
    const isLocationReference=['locations','cities','categories'].includes(resource);
    dialog.classList.toggle('reference-editor-dialog',isLocationReference);
    const details=document.querySelector('#record-details');
    if(isLocationReference){
      form.classList.add('reference-editor-form');
      const introduction=element('p',
        resource==='locations'
          ? (row?'Update this location and its associated city.':'Enter the location name and select its city.')
          : resource==='cities'
            ? (row?'Update this city name.':'Add a city that library locations can use.')
            : (row?'Update the category name or description.':'Add an educational support category to the shared library list.'),
        'reference-editor-intro');
      details.replaceChildren(introduction,form);
    } else {
      details.replaceChildren(form);
    }
    dialog.showModal();
  }catch(error){
    if(resource==='users' && row && identity?.role==='Admin')showAdminMemberActionError(row,'Edit',error);
    else {notification.textContent=error.message;notification.className='';}
  }
}
function confirmRemoval(resource,row) {
  document.querySelector('#dialog-title').textContent=resource==='users'?'Remove user from library?':'Delete shared record?';
  const details=document.querySelector('#record-details');details.replaceChildren();
  if(resource==='users' && identity?.role==='Admin'){
    dialog.classList.add('admin-user-dialog');
    details.append(element('p','Remove '+adminMemberName(row)+' from '+identity.libraries[0].library_name+'?','admin-user-dialog-intro'));
  }
  details.append(info(resource==='users'?'Only this library’s membership or Librarian assignment will be removed. Global person records, other registrations, credits and historical records are preserved. Referenced or nonzero-balance memberships cannot be removed.':'This shared reference is used across all libraries. Deletion is permitted only if no records reference it.'));
  const error=element('p',undefined,'form-error');error.setAttribute('role','alert');error.tabIndex=-1;
  const controls=element('div',undefined,'form-actions');const cancel=action('Cancel',()=>dialog.close());
  const confirm=action(resource==='users'?'Remove from library':'Delete',async()=>{
    confirm.disabled=true;cancel.disabled=true;dialog.dataset.busy='true';document.querySelector('#close-dialog').disabled=true;
    try{const result=await api(`${resource}/${row.id}`,'DELETE');await saved(result.message||'Record deleted.');}
    catch(failure){error.textContent=failure.message;error.focus();}finally{confirm.disabled=false;cancel.disabled=false;dialog.dataset.busy='false';document.querySelector('#close-dialog').disabled=false;}
  },'danger');controls.append(cancel,confirm);details.append(error,controls);dialog.showModal();
}
function managementActions(cell,resource,row) {
  const adminUser=identity?.role==='Admin' && resource==='users' && currentPage()==='users';
  const adminReference=identity?.role==='Admin' && resource==='categories' && ['categories','manage-categories'].includes(currentPage());
  if(adminUser){
    const more=action('⋮',()=>openAdminMemberMenu(more,row),'admin-member-action admin-member-action--more');
    more.setAttribute('aria-label','More actions for '+adminMemberName(row));
    more.setAttribute('aria-haspopup','menu');
    more.setAttribute('aria-expanded','false');
    more.setAttribute('title','More actions');
    cell.append(more);
    return;
  }
  if(resource!=='users'||row.library_count===1){
    const edit=action('Edit',async()=>{edit.disabled=true;try{await openEditor(resource,row);}finally{edit.disabled=false;}},'text-button');
    if(adminReference){edit.classList.add('admin-action-edit');edit.prepend(adminUserActionIcon('edit'));}
    cell.append(adminUser?decorateAdminUserAction(edit,'edit',row):edit);
  }
  const remove=action(resource==='users'?'Remove':'Delete',()=>confirmRemoval(resource,row),'text-button danger-text');
  if(adminReference){remove.classList.add('admin-action-delete');remove.prepend(adminUserActionIcon('remove'));}
  cell.append(adminUser?decorateAdminUserAction(remove,'remove',row):remove);
}

function decisionActions(cell,row) {
  // Only pending services show a decision action. Approval rules remain server-side.
  if(row.status_id!==3 && !['pending','awaiting response'].includes(String(row.status_name||'').trim().toLowerCase()))return;
  const review=action('Review',()=>reviewPendingService(row),'text-button librarian-service-action librarian-service-review');
  review.setAttribute('aria-label','Review pending service '+display(row.service_name));
  review.prepend(adminUserActionIcon('edit'));
  cell.append(review);
}
function reviewPendingService(row) {
  if(!isLibrarian||currentPage()!=='services')return;
  if(row.status_id!==3 && !['pending','awaiting response'].includes(String(row.status_name||'').trim().toLowerCase()))return;
  if(dialog.open)dialog.close();
  dialog.classList.add('librarian-review-dialog');
  document.querySelector('#dialog-title').textContent='Review Service';
  const details=document.querySelector('#record-details');
  details.replaceChildren();
  details.append(element('p','Review the volunteer service before making your decision.','librarian-review-intro'));
  const summary=element('div',undefined,'librarian-review-summary');
  summary.append(element('h3',display(row.service_name),'librarian-review-service-title'));
  const fields=[
    ['Volunteer','volunteer'],['Category','category_name'],['Time Credits','time_credit'],
    ['Status','status_name'],['Description','description']
  ];
  const list=element('dl',undefined,'librarian-review-info');
  for(const [label,key] of fields){
    const item=element('div',undefined,'librarian-review-field');
    item.append(element('dt',label),element('dd',display(row[key])));
    list.append(item);
  }
  summary.append(list);details.append(summary);
  details.append(element('p','Only services that are still awaiting a decision can be approved or rejected. You will confirm your choice before it is saved.','librarian-review-hint'));
  const controls=element('div',undefined,'form-actions librarian-review-controls');
  const cancel=action('Cancel',()=>dialog.close(),'secondary');
  const reject=action('Reject Service',()=>{
    dialog.classList.remove('librarian-review-dialog');
    dialog.close();
    confirmDecision(row,'reject');
  },'secondary librarian-review-reject');
  const approve=action('Approve Service',()=>{
    dialog.classList.remove('librarian-review-dialog');
    dialog.close();
    confirmDecision(row,'approve');
  },'button librarian-review-approve');
  controls.append(cancel,reject,approve);
  details.append(controls);
  dialog.showModal();
}
function sessionRowActions(cell,row) {
  appendSessionLinks(cell,row);
  if(isLibrarian&&row.can_complete===true)
    cell.append(action('Complete Session',()=>confirmSessionCompletion(row),'text-button'));
}
function confirmSessionCompletion(row) {
  if(!isLibrarian||row.can_complete!==true)return;
  document.querySelector('#dialog-title').textContent='Complete this online session?';
  const details=document.querySelector('#record-details');details.replaceChildren();
  details.append(info('Mark “'+row.session_title+'” as Completed for your assigned library. This only changes the session status; attendance is not confirmed and time credits are not processed.'));
  const acknowledgment=element('label');
  const checked=element('input');checked.type='checkbox';
  acknowledgment.append(checked,document.createTextNode(' I understand this does not record attendance or award time credits.'));
  details.append(acknowledgment);
  const error=element('p',undefined,'form-error');error.setAttribute('role','alert');
  const cancel=action('Cancel',()=>dialog.close());
  const confirm=action('Complete Session',async()=>{
    if(!checked.checked)return;
    confirm.disabled=true;cancel.disabled=true;checked.disabled=true;
    dialog.dataset.busy='true';document.querySelector('#close-dialog').disabled=true;
    try{const result=await api('sessions/'+encodeURIComponent(row.id)+'/complete','POST',{});await saved(result.message);}
    catch(failure){error.textContent=failure.message;if(failure.status===409||failure.status===404)await render();}
    finally{
      confirm.disabled=!checked.checked;cancel.disabled=false;checked.disabled=false;
      dialog.dataset.busy='false';document.querySelector('#close-dialog').disabled=false;
    }
  });
  confirm.disabled=true;
  checked.addEventListener('change',()=>{confirm.disabled=!checked.checked;});
  const controls=element('div',undefined,'form-actions');controls.append(cancel,confirm);
  details.append(error,controls);dialog.showModal();
}

function confirmDecision(row,decision,resource='services') {
  const caption=decision==='approve'?'Approve':'Reject';
  const noun=resource==='requests'?'request':'service';
  document.querySelector('#dialog-title').textContent=`${caption} ${noun}?`;
  const details=document.querySelector('#record-details');details.replaceChildren(info(`${caption} “${row.service_name}”? This decision applies only to this eligible pending ${noun}.`));
  const error=element('p',undefined,'form-error');error.setAttribute('role','alert');
  const cancel=action('Cancel',()=>dialog.close());
  const confirm=action(caption,async()=>{
    confirm.disabled=true;cancel.disabled=true;dialog.dataset.busy='true';document.querySelector('#close-dialog').disabled=true;
    try{const result=await api(`${resource}/${row.id}/${decision}`,'POST',{});await saved(result.message);}
    catch(failure){error.textContent=failure.message;if(failure.status===409||failure.status===404)await render();}
    finally{confirm.disabled=false;cancel.disabled=false;dialog.dataset.busy='false';document.querySelector('#close-dialog').disabled=false;}
  });
  const controls=element('div',undefined,'form-actions');controls.append(cancel,confirm);details.append(error,controls);dialog.showModal();
}
