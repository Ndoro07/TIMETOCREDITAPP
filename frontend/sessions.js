// Session pages reuse the existing workspace components, styles and navigation.
function appendSessionLinks(container,row) {
  let href,caption;
  if(isLibraryUser&&row.join_available){
    const params=new URLSearchParams();if(memberLibraryId)params.set('libraryId',memberLibraryId);
    href=`/api/library-user/sessions/${row.id}/join?${params}`;caption='Join Session';
  }else if(isVolunteer&&row.meeting_link){href=row.meeting_link;caption='Meeting Link';}
  if(href){const link=element('a',caption,'button text-button');link.href=href;link.target='_blank';link.rel='noopener noreferrer';container.append(link);}
}
async function renderSessionPlanner(run) {
  const options=await api('session-scheduling');if(run!==generation)return;
  if(!options.available){content.replaceChildren(info(options.reason));return;}
  const box=panel('Session scheduling plan');box.append(info(options.reason));content.replaceChildren(box);
  if(!options.services.length||options.timeslots.length<2){
    box.append(element('p','No eligible approved requests or usable Timeslots are available in this scope. Existing session assignments are excluded.','empty'));return;
  }
  const fields=[{name:'library_id',label:'Registered Library',numeric:true,choices:identity.libraries.map(l=>({value:l.library_id,label:l.library_name}))},
    {name:'service_id',label:'Approved Service',numeric:true,choices:[]},
    {name:'request_ids',label:'Approved Requests',numeric:true,multiple:true,choices:[],hint:'Select one or more requests for the same service. Linked requests are not attendance.'},
    {name:'session_title',label:'Session Title',max:150},{name:'session_date',label:'Session Date',type:'date',hint:'South African time (UTC+02:00).'},
    {name:'start_slot_id',label:'Start Time',numeric:true,choices:options.timeslots.map(s=>({value:s.slot_id,label:s.timeslot}))},
    {name:'end_slot_id',label:'End Time',numeric:true,choices:options.timeslots.map(s=>({value:s.slot_id,label:s.timeslot}))},
    {name:'platform',label:'Platform',max:200},{name:'join_link',label:'Meeting Join Link',type:'url',max:1050},
    {name:'note',label:'Note',type:'textarea',optional:true,max:300}];
  const form=await buildForm(fields,{library_id:memberLibraryId||(identity.libraries.length===1?identity.libraries[0].library_id:'')},async(data)=>{
    const result=await api('session-scheduling/validate','POST',data);
    if(run!==generation)return;
    box.querySelector('.session-plan-result')?.remove();const preview=panel('Validated plan · not saved');preview.classList.add('session-plan-result');
    preview.setAttribute('role','status');preview.append(info(result.message),detailGrid({session_title:result.plan.session_title,session_date:result.plan.session_date,start_time:result.plan.start_time,end_time:result.plan.end_time,linked_requests:result.linked_requests}));box.append(preview);
  },()=>{location.hash='sessions';},{submitLabel:'Validate Session Plan'});
  if(run!==generation)return;
  const library=form.elements.library_id,service=form.elements.service_id,requests=form.elements.request_ids;
  function updateRequests(){
    requests.replaceChildren();for(const r of options.requests.filter(r=>r.service_id===Number(service.value)&&r.library_id===Number(library.value)))requests.add(new Option(`${r.requester} · request ${r.request_id} · ${r.request_reason}`,r.request_id));
    box.querySelector('.session-plan-result')?.remove();
  }
  function updateServices(){
    service.replaceChildren(new Option('Choose approved service',''));
    for(const s of options.services.filter(s=>s.library_id===Number(library.value)))service.add(new Option(s.service_name,s.service_id));updateRequests();
  }
  library.addEventListener('change',updateServices);service.addEventListener('change',updateRequests);
  form.addEventListener('input',()=>box.querySelector('.session-plan-result')?.remove());updateServices();box.append(form);
}
