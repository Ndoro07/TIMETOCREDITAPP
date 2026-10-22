const content = document.querySelector('#content');
const notification = document.querySelector('#notification');
const sidebar = document.querySelector('#sidebar');
const toggle = document.querySelector('#nav-toggle');
const backdrop = document.querySelector('#nav-backdrop');
const title = document.querySelector('#page-title');
const dialog = document.querySelector('#record-dialog');
const state = new Map();
let identity;
let csrfToken;
let generation = 0;

const pages = {
  dashboard: { title: 'Admin dashboard', description: 'An overview of learning, membership and activity at your library.' },
  users: { title: 'Library members', description: 'Library Users, Volunteers and Operators registered at your assigned library.', columns: ['first_name','last_name','username','role','library','membership_no'], detail: true },
  library: { title: 'Your library', description: 'Contact and location information for your assigned library.' },
  cities: { title: 'Cities', description: 'Shared city reference data used across all libraries.', global: true, columns: ['city_name'], detail: true },
  locations: { title: 'Locations', description: 'Shared locations and their associated cities.', global: true, columns: ['location_name','city_name'], detail: true },
  categories: { title: 'Service categories', description: 'Shared learning and volunteer service categories.', global: true, columns: ['category_name','description'], detail: true },
  services: { title: 'Services', description: 'Read-only oversight. Volunteers offer services; Operators approve or reject them.', columns: ['service_name','category_name','volunteer','status_name','time_credit'], detail: true },
  requests: { title: 'Service requests', description: 'Requests for services offered at your library. Volunteers manage request decisions.', columns: ['service_name','requester','request_date','status_name'], detail: true },
  sessions: { title: 'Online sessions', description: 'Read-only session oversight, available when the database confirms a link to your library.', columns: ['session_title','session_date','start_time','end_time','platform','status_name'], detail: true },
  balances: { title: 'Credit balances', description: 'Current membership balances in your library. Manual credit adjustments are not available.', columns: ['first_name','last_name','role','membership_no','credit_balance'] },
  transactions: { title: 'Transactions', description: 'Credit history associated with service requests at your library.', columns: ['transaction_date','service_name','credit_amount','type_name','operator','status_name'], detail: true },
  reports: { title: 'Library reports', description: 'Library-scoped summaries based on current database records.' },
  profile: { title: 'My profile', description: 'Your account information and library assignment.' },
};
const navigation = [
  ['⌂','Dashboard',[['Dashboard','dashboard']]], ['♙','Users',[['Manage Users','users']]],
  ['▥','Libraries',[['View Library','library']]], ['◎','Cities & Locations',[['View Cities','cities'],['View Locations','locations']]],
  ['▦','Service Categories',[['View Categories','categories']]], ['≡','Services',[['View Services','services'],['View Service Requests','requests']]],
  ['◷','Online Sessions',[['View Sessions','sessions']]], ['↔','Time Credits',[['View Credit Balances','balances'],['View Transactions','transactions']]],
  ['▤','Reports',[['Library Reports','reports']]], ['○','My Profile',[['View Profile','profile']]], ['↪','Logout',[['Logout','logout']]],
];
function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text !== undefined) item.textContent = text;
  if (className) item.className = className;
  return item;
}
function label(key) { return key.replace(/_/g, ' ').replace(/\b\w/g, (character) => character.toUpperCase()); }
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

for (const [icon, group, links] of navigation) {
  const details = element('details');
  const summary = element('summary');
  const glyph = element('span', icon, 'nav-icon'); glyph.setAttribute('aria-hidden', 'true');
  summary.append(glyph, document.createTextNode(group)); details.append(summary);
  for (const [text, page] of links) {
    const link = element('a', text); link.href = `#${page}`; link.dataset.page = page;
    link.addEventListener('click', (event) => {
      setNavigation(false);
      if (page === 'logout') { event.preventDefault(); logout(); }
      else if (currentPage() === page) render();
    });
    details.append(link);
  }
  document.querySelector('#navigation').append(details);
}
function currentPage() { return location.hash.slice(1) || 'dashboard'; }
async function api(route) {
  const response = await fetch(`/api/admin/${route}`);
  if (response.status === 401) { location.assign('/login'); throw new Error('Your session has ended. Please log in.'); }
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The requested information is unavailable.');
  return data;
}
function detailGrid(record) {
  const list = element('dl', undefined, 'detail-grid');
  for (const [key, value] of Object.entries(record)) {
    const item = element('div'); item.append(element('dt', label(key)), element('dd', display(value))); list.append(item);
  }
  return list;
}
function table(rows, columns, onView) {
  const scroll = element('div', undefined, 'table-scroll');
  scroll.tabIndex = 0; scroll.setAttribute('role', 'region'); scroll.setAttribute('aria-label', 'Data table');
  const grid = element('table');
  const head = element('thead'); const heading = element('tr');
  for (const column of columns) { const cell = element('th', label(column)); cell.scope = 'col'; heading.append(cell); }
  if (onView) { const cell = element('th', 'Actions'); cell.scope = 'col'; heading.append(cell); }
  head.append(heading); grid.append(head);
  const body = element('tbody');
  for (const row of rows) {
    const tr = element('tr');
    for (const column of columns) {
      const td = element('td');
      if (column === 'status_name' && row[column]) {
        const badge = element('span', row[column], 'badge'); badge.dataset.status = String(row[column]).toLowerCase(); td.append(badge);
      } else td.textContent = display(row[column]);
      tr.append(td);
    }
    if (onView) {
      const td = element('td'); const button = element('button', 'View', 'text-button');
      button.setAttribute('aria-label', `View record ${row.id}`);
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await onView(row); } catch (error) { notification.textContent = error.message; }
        finally { button.disabled = false; }
      });
      td.append(button); tr.append(td);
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
  for (const choice of values) select.add(new Option(choice, choice));
  select.value = value || ''; wrapper.append(fieldLabel, select); form.append(wrapper);
}
function filters(page, options) {
  const form = element('form', undefined, 'filters');
  const search = element('div', undefined, 'search-field');
  const fieldLabel = element('label', 'Search'); fieldLabel.htmlFor = 'search';
  const input = element('input'); input.id = 'search'; input.name = 'search'; input.type = 'search'; input.maxLength = 100; input.value = options.search || ''; input.placeholder = `Search ${pages[page].title.toLowerCase()}…`;
  search.append(fieldLabel, input); form.append(search);
  if (['users','balances'].includes(page)) addSelect(form, 'Roles', 'role', ['Library User','Volunteer','Operator'].filter((role) => page !== 'balances' || role !== 'Operator'), options.role);
  if (['services','requests','sessions','transactions'].includes(page)) {
    const field = element('div'); const statusLabel = element('label', 'Status name'); statusLabel.htmlFor = 'status';
    const status = element('input'); status.id = 'status'; status.name = 'status'; status.placeholder = 'Any status'; status.maxLength = 100; status.value = options.status || '';
    field.append(statusLabel, status); form.append(field);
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
async function renderList(page, run) {
  const options = state.get(page) || { page: 1 };
  const params = new URLSearchParams(Object.entries(options).filter(([,value]) => value !== ''));
  const data = await api(`${page}?${params}`);
  if (run !== generation) return;
  content.replaceChildren();
  if (pages[page].global) content.append(info('Global reference data — these records are shared by every library.'));
  if (!data.available) { content.append(info(data.reason)); return; }
  const box = panel(pages[page].title); box.append(filters(page, options));
  if (!data.rows.length) box.append(element('p', options.search || options.status || options.role ? 'No records match these filters.' : 'No records to display.', 'empty'));
  else box.append(table(page === 'users' ? data.rows.map((row) => ({ ...row, library: identity.libraries[0].library_name })) : data.rows, pages[page].columns, pages[page].detail ? async (row) => {
    const detail = await api(`${page}/${row.id}`);
    document.querySelector('#dialog-title').textContent = `${pages[page].title} · record ${row.id}`;
    const details = document.querySelector('#record-details'); details.replaceChildren();
    if (page === 'users') details.append(info(detail.record.library_count > 1 ? 'This person belongs to multiple libraries. Global personal details must not be silently changed by one library.' : 'Account editing is unavailable until database configuration review is complete.'));
    details.append(detailGrid(detail.record)); dialog.showModal();
  } : null));
  const pagination = element('div', undefined, 'pagination');
  pagination.append(element('span', `${data.total} record${data.total === 1 ? '' : 's'} · page ${data.page} of ${Math.max(1, Math.ceil(data.total / data.pageSize))}`));
  const controls = element('div');
  const previous = element('button', 'Previous', 'secondary'); previous.disabled = data.page <= 1;
  const next = element('button', 'Next', 'secondary'); next.disabled = data.page * data.pageSize >= data.total;
  previous.addEventListener('click', () => { state.set(page, { ...options, page: data.page - 1 }); render(); });
  next.addEventListener('click', () => { state.set(page, { ...options, page: data.page + 1 }); render(); });
  controls.append(previous, next); pagination.append(controls); box.append(pagination); content.append(box);
}
async function renderDashboard(run) {
  const data = await api('dashboard'); if (run !== generation) return;
  content.replaceChildren();
  const stats = element('div', undefined, 'stats');
  const names = { library_users: 'Library Users', volunteers: 'Volunteers', operators: 'Operators', approved_services: 'Approved services', pending_services: 'Pending services', service_requests: 'Service requests', online_sessions: 'Online sessions' };
  for (const [key, name] of Object.entries(names)) {
    const card = element('div', undefined, 'stat');
    card.append(element('span', name, 'stat-label'), element('strong', data.counts[key] == null ? 'Unavailable' : new Intl.NumberFormat().format(data.counts[key]), 'stat-value'), element('span', 'Your assigned library', 'stat-hint'));
    stats.append(card);
  }
  content.append(stats);
  if (!data.sessionAvailability.available) content.append(info(data.sessionAvailability.reason));
  const quick = panel('Quick access'); const actions = element('div', undefined, 'quick-actions');
  for (const [text, page] of [['Library members','users'],['View services','services'],['Library reports','reports']]) {
    const action = element('a', text); action.href = `#${page}`; actions.append(action);
  }
  quick.append(actions); content.append(quick);
  const recent = panel('Recent services');
  recent.append(data.recentServices.length ? table(data.recentServices, ['service_name','created_at','status_name']) : element('p', 'No service activity is recorded for this library.', 'empty'));
  content.append(recent);
}
async function renderReports(run) {
  const report = await api('reports'); if (run !== generation) return;
  content.replaceChildren();
  const actions = document.querySelector('#page-actions');
  const download = element('a', 'Export CSV', 'button'); download.href = '/api/admin/reports.csv'; download.download = 'library-reports.csv'; actions.append(download);
  const selectWrapper = element('div'); const selectLabel = element('label', 'Report section'); selectLabel.htmlFor = 'report-section';
  const select = element('select'); select.id = 'report-section'; select.add(new Option('All sections',''));
  const names = { usersByRole: 'Members by role', servicesByStatus: 'Services by status', requestsByStatus: 'Requests by status', creditBalances: 'Membership credit balances', transactionsByType: 'Transaction credits by type', sessionsByStatus: 'Online sessions by status' };
  const grid = element('div', undefined, 'report-grid');
  for (const [key, name] of Object.entries(names)) {
    select.add(new Option(name,key)); const box = panel(name); box.dataset.report = key;
    const rows = report[key];
    if (rows === null) box.append(info(report.sessionAvailability.reason));
    else if (!rows.length) box.append(element('p', 'No records in your library.', 'empty'));
    else box.append(table(rows, ['label', ...(key === 'creditBalances' ? ['memberships'] : []), ...(key === 'transactionsByType' ? ['transactions'] : []), 'value']));
    grid.append(box);
  }
  select.addEventListener('change', () => { for (const section of grid.children) section.hidden = Boolean(select.value && select.value !== section.dataset.report); });
  selectWrapper.append(selectLabel, select); content.append(selectWrapper, grid);
}
async function render() {
  if (!identity) return;
  const page = currentPage();
  const definition = pages[page]; if (!definition) { location.hash = 'dashboard'; return; }
  const run = ++generation;
  setNavigation(false);
  for (const link of document.querySelectorAll('nav a')) {
    if (link.dataset.page === page) { link.setAttribute('aria-current','page'); link.closest('details').open = true; }
    else link.removeAttribute('aria-current');
  }
  title.textContent = page === 'dashboard' ? `Welcome back, ${identity.first_name}` : definition.title;
  document.title = `${definition.title} · Library Learning`;
  document.querySelector('#breadcrumb-page').textContent = definition.title;
  document.querySelector('#page-description').textContent = definition.description;
  document.querySelector('#scope').textContent = definition.global ? 'Global · shared by all libraries' : identity.libraries[0].library_name;
  document.querySelector('#page-actions').replaceChildren(); notification.textContent = '';
  content.setAttribute('aria-busy','true'); content.replaceChildren(element('p','Loading records…','loading')); title.focus({ preventScroll: true });
  try {
    if (page === 'dashboard') await renderDashboard(run);
    else if (page === 'reports') await renderReports(run);
    else if (page === 'library' || page === 'profile') {
      const data = await api(page); if (run !== generation) return;
      const box = panel(definition.title); box.append(detailGrid(data)); content.replaceChildren(box);
    } else await renderList(page, run);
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
    if (data.user.role !== 'Admin') { location.assign(data.user.dashboard); return; }
    identity = data.user; csrfToken = data.csrfToken;
    document.querySelector('#sidebar-library').textContent = identity.libraries[0].library_name;
    document.querySelector('#logout').disabled = false;
    await render();
  } catch (error) { notification.textContent = error.message; content.replaceChildren(); content.setAttribute('aria-busy','false'); }
})();
