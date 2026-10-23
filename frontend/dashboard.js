const message = document.querySelector('#message');
const logout = document.querySelector('#logout');
let csrfToken;
async function load() {
  const response = await fetch('/api/session');
  if (response.status === 401) { window.location.assign('/login'); return; }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  if (!data.user) { window.location.assign('/login'); return; }
  const user = data.user;
  const roleCaption = user.role === 'Operator' ? 'Librarian' : user.role;
  if (window.location.pathname !== user.dashboard) { window.location.assign(user.dashboard); return; }
  csrfToken = data.csrfToken;
  document.querySelector('#welcome').textContent = `Welcome back, ${user.first_name}`;
  document.querySelector('#dashboard-title').textContent = `${roleCaption} Dashboard`;
  document.querySelector('#role').textContent = roleCaption;
  document.title = `${roleCaption} Dashboard · Library Learning Services and Credits System`;
  document.querySelector('#library-heading').textContent = ['Admin', 'Operator'].includes(user.role) ? 'Assigned library' : 'Registered libraries';
  const list = document.querySelector('#libraries');
  for (const library of user.libraries) {
    const item = document.createElement('li'); item.textContent = library.library_name; list.append(item);
  }
  if (user.libraries.length > 1) {
    document.querySelector('#filter').hidden = false;
    const select = document.querySelector('#library');
    select.add(new Option('All registered libraries', ''));
    for (const library of user.libraries) select.add(new Option(library.library_name, library.library_id));
    select.addEventListener('change', async () => {
      try {
        const result = await fetch(`/api/dashboard${select.value ? `?libraryId=${encodeURIComponent(select.value)}` : ''}`);
        const payload = await result.json();
        if (!result.ok) throw new Error(payload.error);
        document.querySelector('#selected-library').textContent = `Showing: ${payload.libraries.map((l) => l.library_name).join(', ')}`;
        message.textContent = '';
      } catch (error) { document.querySelector('#selected-library').textContent = ''; message.textContent = error.message; }
    });
  }
  document.querySelector('#membership').hidden = false;
  message.textContent = '';
  logout.disabled = false;
}
logout.addEventListener('click', async () => {
  logout.disabled = true;
  try {
    const response = await fetch('/logout', { method: 'POST', headers: { 'X-CSRF-Token': csrfToken } });
    if (!response.ok) throw new Error('Logout failed. Reload and try again.');
    window.location.assign('/login');
  } catch (error) { message.textContent = error.message; logout.disabled = false; }
});
load().catch((error) => { message.textContent = error.message; });
