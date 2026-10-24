// Shared library scope for Volunteer and Library User workspaces.
let memberLibraryId='';
const memberScopedPages=new Set(['dashboard','services','requests','credits','transactions','sessions','schedule-session','joined-sessions']);
function memberScopeLabel() {
  return memberLibraryId ? identity.libraries.find((l)=>String(l.library_id)===memberLibraryId)?.library_name || 'Registered library' : identity.libraries.length>1?'All registered libraries':identity.libraries[0].library_name;
}
function appendMemberLibraryFilter(page) {
  if(!memberScopedPages.has(page))return;
  const wrapper=element('div',undefined,'workspace-filter');
  const caption=element('label','Library scope');caption.htmlFor='workspace-library';
  const select=element('select');select.id='workspace-library';select.add(new Option('All registered libraries',''));
  for(const library of identity.libraries)select.add(new Option(library.library_name,String(library.library_id)));
  select.value=memberLibraryId;
  select.addEventListener('change',()=>{
    memberLibraryId=select.value;
    for(const [key,options] of state)state.set(key,{...options,page:1});
    render();
  });
  wrapper.append(caption,select);document.querySelector('#page-actions').append(wrapper);
}
