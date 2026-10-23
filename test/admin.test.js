const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createApp } = require('../backend/app');
const { fixtures, TEST_PASSWORD } = require('../fixtures/admin');
const { csvCell } = require('../backend/admin/routes');

async function client(t, role = 'Admin', libraryId = 1) {
  const data = fixtures(role, libraryId);
  const server = createApp({ repository: data.identityRepository, adminRepository: data.adminRepository,
    sessionSecret: 'isolated-admin-test-secret-longer-than-32', logger: { error() {} } }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '', token;
  async function request(route, method = 'GET', body, useToken = token) {
    const response = await fetch(base + route, { method, redirect: 'manual', headers: { Cookie: cookie,
      'X-CSRF-Token': useToken || '', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (response.headers.get('set-cookie')) cookie = response.headers.get('set-cookie').split(';')[0];
    return response;
  }
  async function login() {
    token = (await (await request('/api/session')).json()).csrfToken;
    assert.equal((await request('/login', 'POST', { username: 'admin-test', password: TEST_PASSWORD })).status, 200);
    token = (await (await request('/api/session')).json()).csrfToken;
  }
  return { request, login, ...data };
}

test('all Admin endpoints require authentication', async (t) => {
  const c = await client(t);
  for (const path of ['dashboard','users','library','cities','locations','categories','services','requests','sessions','balances','transactions','reports','reports.csv','profile']) {
    assert.equal((await c.request(`/api/admin/${path}`)).status, 401, path);
  }
  assert.equal(c.calls.length, 0);
});
for (const role of ['Operator','Volunteer','Library User']) {
  test(`${role} cannot read Admin endpoints, including shared references`, async (t) => {
    const c = await client(t, role); await c.login();
    for (const path of ['dashboard','users','services','requests','cities','locations','categories','reports.csv','profile']) {
      assert.equal((await c.request(`/api/admin/${path}`)).status, 403, path);
    }
    assert.equal(c.calls.length, 0);
  });
}
test('Admin dashboard, library and profile use session-derived identity only', async (t) => {
  const c = await client(t); await c.login();
  const dashboard = await (await c.request('/api/admin/dashboard')).json();
  assert.equal(dashboard.counts.approved_services, 1);
  assert.equal(dashboard.counts.online_sessions, 1);
  assert.equal(dashboard.recentServices.length, 1);
  assert.equal((await (await c.request('/api/admin/library')).json()).library_id, 1);
  const profile = await (await c.request('/api/admin/profile?personId=999')).json();
  assert.equal(profile.person_id, 5); assert.equal(profile.password, undefined);
  assert.equal((await c.request('/api/admin/library?libraryId=2')).status, 403);
  assert.equal((await c.request('/api/admin/profile/999')).status, 404);
  assert.deepEqual(c.calls.filter((call) => call.assigned !== undefined).map((call) => call.assigned), [1,1]);
});
for (const resource of ['users','services','requests','sessions','transactions']) {
  test(`${resource}: lists and individual details are scoped to the assigned library`, async (t) => {
    const c = await client(t); await c.login();
    const response = await c.request(`/api/admin/${resource}`);
    assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'no-store');
    const data = await response.json();
    assert.equal(data.rows.length, 1); assert.equal(data.rows[0].library_id, 1);
    assert.equal((await c.request(`/api/admin/${resource}/${resource === 'users' ? 10 : 1}`)).status, 200);
    assert.equal((await c.request(`/api/admin/${resource}/99`)).status, 404);
    assert.equal((await c.request(`/api/admin/${resource}?libraryId=2`)).status, 403);
    assert.equal((await c.request(`/api/admin/${resource}?libraryId=1&libraryId=2`)).status, 403);
    assert.equal((await c.request(`/api/admin/${resource}/1%20OR%201=1`)).status, 400);
    assert(c.calls.every((call) => call.assigned === 1));
  });
}
test('search, filtering, pagination and shared-reference scope are explicit', async (t) => {
  const c = await client(t); await c.login();
  const cities = await (await c.request('/api/admin/cities?page=2&pageSize=20')).json();
  assert.equal(cities.rows.length, 5); assert.equal(cities.scope, 'global');
  assert.equal((await (await c.request('/api/admin/users?search=nomatch')).json()).rows.length, 0);
  assert.equal((await (await c.request('/api/admin/users?role=Volunteer')).json()).rows.length, 0);
  assert.equal((await (await c.request('/api/admin/services?status=Approved')).json()).rows.length, 1);
  for (const query of ['page=0','pageSize=1000','page=1&page=2','role=Admin','status=x&status=y','search=x&search=y']) {
    assert.equal((await c.request('/api/admin/users?' + query)).status, 400, query);
  }
  const other = await client(t, 'Admin', 2); await other.login();
  assert.equal((await (await other.request('/api/admin/cities')).json()).total, 25);
  assert.equal((await (await other.request('/api/admin/services')).json()).rows[0].id, 99);
});
test('balances and reports do not expose unrelated-library balances; CSV export is protected', async (t) => {
  const c = await client(t); await c.login();
  const balances = await (await c.request('/api/admin/balances')).json();
  assert.deepEqual(balances.rows.map((row) => row.credit_balance), [7]);
  const reports = await (await c.request('/api/admin/reports')).json();
  assert.equal(reports.creditBalances[0].value, 7);
  c.reports.servicesByStatus[0].label = '=HYPERLINK("bad")';
  const csv = await c.request('/api/admin/reports.csv');
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  const text = await csv.text(); assert.match(text, /'=HYPERLINK/); assert(!text.includes('1000'));
  assert.equal((await c.request('/api/admin/reports.csv?libraryId=2')).status, 403);
});
test('unsupported workflow writes stay unavailable and CSRF checks still run first', async (t) => {
  const c = await client(t); await c.login();
  for (const [method, path] of [['PATCH','library'],['PATCH','locations/1'],['PATCH','services/1'],['POST','transactions'],['POST','sessions']]) {
    assert.equal((await c.request('/api/admin/' + path, method, { libraryId: 2 }, 'wrong')).status, 403);
    const result = await c.request('/api/admin/' + path, method, { libraryId: 2 });
    assert.equal(result.status, 405); assert.match((await result.json()).error, /No data has changed/);
  }
  assert.equal(c.calls.length, 0);
});
test('spreadsheet formula injection and quoting are handled in report exports', () => {
  for (const value of ['=1+1','+cmd','-cmd','@SUM(A1)','  =2','\t=2']) assert.match(csvCell(value), /^"'/);
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
});

test('Admin service and request oversight cannot create, approve, reject, edit or delete workflow records', async (t) => {
  const c = await client(t); await c.login();
  for (const resource of ['services','requests']) {
    for (const [method,path] of [['POST',resource],['PUT',resource+'/1'],['PATCH',resource+'/1'],['DELETE',resource+'/1'],['POST',resource+'/1/approve'],['POST',resource+'/1/reject']]) {
      assert.equal((await c.request('/api/admin/'+path,method,{status:'Approved'})).status,405,method+' '+path);
    }
  }
  assert.equal(c.calls.length,0);
});
