// Session pages reuse the existing workspace components, styles and navigation.
async function sessionOperationKey(data) {
  const canonical=Object.fromEntries(Object.keys(data).sort().map(key=>[key,key==='request_ids'?[...data[key]].sort((a,b)=>a-b):typeof data[key]==='string'?data[key].trim():data[key]]));
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(canonical)));
  const fingerprint=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('');
  const storageKey=`timetocredit-session-operation:${identity.person_id}:${fingerprint}`;
  let key=sessionStorage.getItem(storageKey);
  if(!key){key=crypto.randomUUID();sessionStorage.setItem(storageKey,key);}
  // Store only a payload digest and UUID, never meeting links or request details.
  return {key,storageKey};
}
function appendSessionLinks(container,row) {
  let href,caption;
  if(isLibraryUser&&row.join_available){
    const params=new URLSearchParams();if(memberLibraryId)params.set('libraryId',memberLibraryId);
    href=`/api/library-user/sessions/${row.id}/join?${params}`;caption='Join Session';
  }else if(isVolunteer&&row.meeting_link){href=row.meeting_link;caption='Meeting Link';}
  if(href){
    const link=element('a',caption,'button text-button session-join-action');
    link.href=href;link.target='_blank';link.rel='noopener noreferrer';
    if(isLibraryUser)link.setAttribute('aria-label','Join session: '+String(row.session_title||'scheduled session'));
    container.append(link);
  }else if(isLibraryUser){
    const labels={
      upcoming:'Opens 10 min early',
      ended:'Session ended',
      completed:'Completed — cannot join',
      cancelled:'Session cancelled',
      processed:'Credits processed',
      invalid:'Schedule unavailable',
      unavailable:'Join unavailable'
    };
    const label=element('span',labels[row.join_state]||'Join unavailable','session-join-unavailable');
    label.title=row.link_note||'This session cannot be joined now.';
    label.setAttribute('aria-label',label.title);
    container.append(label);
  }
}
async function renderSessionPlanner(run) {
  const options=await api('session-scheduling');if(run!==generation)return;
  if(!options.available){content.replaceChildren(info(options.reason));return;}
  const box=panel('Create Group Session');
  box.classList.add('volunteer-form-panel','volunteer-session-panel');
  box.append(element('p','Plan one online learning session for one or more approved requests at the same registered library.','volunteer-form-intro'));
  box.append(info(options.reason));content.replaceChildren(box);
  if(!options.services.length||options.timeslots.length<2){
    box.append(element('p','No eligible approved requests or usable Timeslots are available in this scope. Existing session assignments are excluded.','empty'));return;
  }
  const fields=[{name:'library_id',label:'Registered Library',numeric:true,choices:identity.libraries.map(l=>({value:l.library_id,label:l.library_name}))},
    {name:'service_id',label:'Approved Service',numeric:true,choices:[]},
    {name:'request_ids',label:'Approved Requests',numeric:true,multiple:true,checkboxGroup:true,hint:'Check one or more requests for the same service and library. Linked requests are not attendance.'},
    {name:'session_title',label:'Session Title',max:150},{name:'session_date',label:'Session Date',type:'date',hint:'South African time (UTC+02:00).'},
    {name:'start_slot_id',label:'Start Time',numeric:true,choices:options.timeslots.map(s=>({value:s.slot_id,label:s.timeslot}))},
    {name:'end_slot_id',label:'End Time',numeric:true,choices:options.timeslots.map(s=>({value:s.slot_id,label:s.timeslot}))},
    {name:'platform',label:'Platform',max:200},{name:'join_link',label:'Meeting Join Link',type:'url',max:1050},
    {name:'note',label:'Note',type:'textarea',optional:true,max:300}];
  const form=await buildForm(fields,{library_id:memberLibraryId||(identity.libraries.length===1?identity.libraries[0].library_id:'')},async(data)=>{
    if(options.writingEnabled===true){
      const controls=[...form.querySelectorAll('input,select,textarea')];controls.forEach(control=>{control.disabled=true;});
      try{
        const operation=await sessionOperationKey(data);
        const result=await api('sessions','POST',data,operation.key);
        // Uncertain failures retain the key, including across page reloads in this tab.
        try{sessionStorage.removeItem(operation.storageKey);}catch{ /* A committed result remains success. */ }
        if(run!==generation)return;
        const success=panel('Session created');success.classList.add('session-plan-result');success.setAttribute('role','status');
        success.append(info(result.message),detailGrid({...result.session,linked_requests:result.linked_requests}),action('View My Sessions',()=>{location.hash='sessions';}));
        box.replaceChildren(success);
      }catch(failure){
        if(!failure.status||failure.status>=500)throw new Error('The creation result could not be confirmed. Retry the unchanged form to reuse this operation, or check My Sessions before starting a new plan.');
        throw failure;
      }finally{controls.forEach(control=>{control.disabled=false;});}
      return;
    }
    // Clear any previous confirmation before validation. A new conflict must not
    // leave an old "valid" preview visible below the error message.
    box.querySelector('.session-plan-result')?.remove();
    const result=await api('session-scheduling/validate','POST',data);
    if(run!==generation)return;
    const preview=panel('Validated group session plan · not saved');preview.classList.add('session-plan-result');
    preview.setAttribute('role','status');
    const selectedLibrary=identity.libraries.find(l=>l.library_id===result.plan.library_id);
    const selectedService=options.services.find(s=>s.service_id===result.plan.service_id&&s.library_id===result.plan.library_id);
    preview.append(info(result.message),detailGrid({
      library_name:selectedLibrary?.library_name||'Registered library',
      service_name:selectedService?.service_name||'Approved service',
      session_title:result.plan.session_title,session_date:result.plan.session_date,
      start_time:result.plan.start_time,end_time:result.plan.end_time,
      platform:result.plan.platform,linked_requests:result.linked_requests
    }));
    const people=element('section',undefined,'session-plan-learners');
    people.append(element('h3','Selected approved requests'));
    const list=element('ul');
    for(const id of result.plan.request_ids){
      const request=options.requests.find(r=>r.request_id===id&&r.service_id===result.plan.service_id&&r.library_id===result.plan.library_id);
      if(request)list.append(element('li',`${request.requester} · ${request.request_reason||'Approved learning request'}`));
    }
    people.append(list);preview.append(people);
    preview.append(element('p','Preview only. Existing linked-session times were checked, but no booking was saved or reserved. The server must recheck eligibility and conflicts before any future creation.','field-hint'));
    box.append(preview);
  },()=>{location.hash='sessions';},{submitLabel:options.writingEnabled===true?'Create Session':'Validate Session Plan'});
  if(run!==generation)return;
  const library=form.elements.library_id,service=form.elements.service_id,requests=form.querySelector('#edit-request_ids');
  const selection=element('p','0 approved requests selected. One session will link all selected requests.','field-hint');selection.setAttribute('role','status');requests.after(selection);
  const updateCount=()=>{selection.textContent=`${requests.querySelectorAll('input:checked').length} approved requests selected. One session will link all selected requests.`;};
  requests.addEventListener('change',updateCount);
  function updateRequests(){
    requests.replaceChildren();for(const r of options.requests.filter(r=>r.service_id===Number(service.value)&&r.library_id===Number(library.value))){
      const caption=element('label'),check=element('input');check.type='checkbox';check.name='request_ids';check.value=r.request_id;
      caption.append(check,document.createTextNode(`${r.requester} · ${r.request_reason||'Approved learning request'}`));requests.append(caption);
    }
    box.querySelector('.session-plan-result')?.remove();
    updateCount();
  }
  function updateServices(){
    service.replaceChildren(new Option('Choose approved service',''));
    for(const s of options.services.filter(s=>s.library_id===Number(library.value)))service.add(new Option(s.service_name,s.service_id));updateRequests();
  }
  library.addEventListener('change',updateServices);service.addEventListener('change',updateRequests);
  form.addEventListener('input',()=>box.querySelector('.session-plan-result')?.remove());updateServices();box.append(form);
}
