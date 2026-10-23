const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const bcrypt = require('bcryptjs');
const { createApp } = require('../backend/app');
const { ROLE_PATHS, authorizeLibrary, authorizeRecord, resolveIdentity } = require('../backend/auth/authorization');

const password = 'test password';
const hash = bcrypt.hashSync(password, 4);
const library = (id) => ({ library_id: id, library_name: `Library ${id}` });
function fixture(role = 'Admin', ids = [1]) {
  return {
    persons: [{ person_id: 10, first_name: 'Alex', role, password: hash }],
    roles: [{ role, role_id: 20 }],
    memberships: ids.map((id) => ({ role, role_id: 20, ...library(id) })),
  };
}
async function setup(t, { data = fixture(), people = [{ person_id: 10, password: hash }], loginLimit = 100, databaseFailure = false } = {}) {
  let state = data;
  const repository = {
    async findByUsername(username) { if (databaseFailure) throw new Error('private SQL connection detail'); return username === 'alex' ? people : []; },
    async loadIdentity(id) { assert.equal(id, 10); return structuredClone(state); },
  };
  const app = createApp({ repository, sessionSecret: 'isolated-test-secret-at-least-32-characters', loginLimit, logger: { error() {} } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }));
  const base = `http://127.0.0.1:${server.address().port}`;
  let cookie = '';
  let csrf = '';
  async function request(route, { method = 'GET', body, token = csrf, useCookie = cookie } = {}) {
    const result = await fetch(base + route, { method, redirect: 'manual', headers: {
      Cookie: useCookie, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(method !== 'GET' ? { 'X-CSRF-Token': token } : {}),
    }, body: body === undefined ? undefined : JSON.stringify(body) });
    const setCookie = result.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    return result;
  }
  async function session() {
    const result = await request('/api/session');
    const json = await result.json();
    if (result.ok) csrf = json.csrfToken;
    return { result, json };
  }
  async function login(body = { username: 'alex', password }) {
    if (!csrf) await session();
    return request('/login', { method: 'POST', body });
  }
  return { request, login, session, revoke(value) { state = value; }, get cookie() { return cookie; }, get csrf() { return csrf; } };
}

for (const [role, dashboard] of Object.entries(ROLE_PATHS)) {
  test(`${role}: login, assigned library, role isolation and cross-library denial`, async (t) => {
    const client = await setup(t, { data: fixture(role) });
    const login = await client.login();
    assert.equal(login.status, 200);
    assert.deepEqual(await login.json(), { redirect: dashboard });
    assert.match(login.headers.get('set-cookie'), /HttpOnly/);
    assert.match(login.headers.get('set-cookie'), /SameSite=Strict/);
    const { json } = await client.session();
    assert.equal(json.user.role, role);
    assert.equal(json.user.password, undefined);
    assert.deepEqual(json.user.libraries, [library(1)]);
    assert.equal((await client.request(dashboard)).status, 200);
    for (const other of Object.values(ROLE_PATHS).filter((p) => p !== dashboard)) {
      assert.equal((await client.request(other)).status, 403);
    }
    assert.equal((await client.request('/api/dashboard?libraryId=1')).status, 200);
    for (const id of ['2', '-1', '0', '1abc', '1%20OR%201=1', '1&libraryId=2', '2147483648']) {
      assert.equal((await client.request(`/api/dashboard?libraryId=${id}`)).status, 403, id);
    }
    assert.equal((await client.request('/api/dashboard?libraryId=2', { body: undefined })).status, 403);
    const response = await client.request('/api/dashboard');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual((await response.json()).libraries, [library(1)]);
    // An individually loaded record in another library must fail for every role.
    assert.throws(() => authorizeRecord(json.user, { library_id: 2, owner_person_id: 10 }), /Access denied/);
    assert.equal(authorizeRecord(json.user, { library_id: 1 }).library_id, 1);
  });
}

for (const role of ['Volunteer', 'Library User']) {
  test(`${role}: resolves and filters multiple memberships without granting other libraries`, async (t) => {
    const client = await setup(t, { data: fixture(role, [1, 2, 2]) });
    assert.equal((await client.login()).status, 200);
    const { json } = await client.session();
    assert.deepEqual(json.user.libraries, [library(1), library(2)]);
    const response = await client.request('/api/dashboard?libraryId=2');
    assert.deepEqual((await response.json()).libraries, [library(2)]);
    assert.equal((await client.request('/api/dashboard?libraryId=3')).status, 403);
  });
}

for (const [label, mutate] of [
  ['missing role record', (d) => { d.roles = []; }],
  ['conflicting role records', (d) => { d.roles.push({ role: 'Operator', role_id: 21 }); }],
  ['duplicate same-role records', (d) => { d.roles.push({ ...d.roles[0] }); }],
  ['mismatched person role', (d) => { d.persons[0].role = 'Volunteer'; }],
  ['unknown role', (d) => { d.persons[0].role = 'Other'; }],
  ['missing library assignment', (d) => { d.memberships = []; }],
  ['invalid library id', (d) => { d.memberships[0].library_id = null; }],
  ['membership from another role record', (d) => { d.memberships[0].role_id = 999; }],
  ['ambiguous Admin libraries', (d) => { d.memberships.push({ ...d.memberships[0], ...library(2) }); }],
]) {
  test(`rejects ${label} without establishing authentication`, async (t) => {
    const data = fixture(); mutate(data);
    const client = await setup(t, { data });
    const result = await client.login();
    assert.equal(result.status, 403);
    assert.match((await result.json()).error, /assignment/);
    assert.equal((await client.request('/api/dashboard')).status, 401);
  });
}

for (const [label, options, credentials] of [
  ['wrong password', {}, { username: 'alex', password: 'wrong' }],
  ['unknown username', {}, { username: 'nobody', password }],
  ['plaintext password', { people: [{ person_id: 10, password }] }, undefined],
  ['malformed bcrypt hash', { people: [{ person_id: 10, password: '$2b$10$bad' }] }, undefined],
  ['duplicate username', { people: [{ person_id: 10, password: hash }, { person_id: 11, password: hash }] }, undefined],
  ['SQL injection username', {}, { username: "' OR 1=1 --", password }],
  ['non-string username', {}, { username: { value: 'alex' }, password }],
  ['overlong password', {}, { username: 'alex', password: 'x'.repeat(73) }],
]) {
  test(`generic credentials failure: ${label}`, async (t) => {
    const client = await setup(t, options);
    const result = await client.login(credentials);
    assert.equal(result.status, 401);
    assert.deepEqual(await result.json(), { error: 'Invalid username or password.' });
    assert.equal((await client.request('/api/dashboard')).status, 401);
  });
}

test('unauthenticated dashboards redirect; APIs and hidden template remain protected', async (t) => {
  const client = await setup(t);
  for (const route of Object.values(ROLE_PATHS)) {
    const response = await client.request(route);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get('location'), '/login');
  }
  assert.equal((await client.request('/api/dashboard')).status, 401);
  assert.equal((await client.request('/dashboard.html')).status, 404);
});

test('session fixation protection, CSRF enforcement, logout and old session rejection', async (t) => {
  const client = await setup(t);
  await client.session();
  const oldCookie = client.cookie;
  const oldToken = client.csrf;
  assert.equal((await client.login()).status, 200);
  assert.notEqual(client.cookie, oldCookie);
  assert.equal((await client.request('/api/dashboard', { useCookie: oldCookie })).status, 401);
  assert.equal((await client.request('/logout', { method: 'POST', token: oldToken })).status, 403);
  await client.session();
  const authenticatedCookie = client.cookie;
  assert.equal((await client.request('/logout', { method: 'POST' })).status, 204);
  assert.equal((await client.request('/api/dashboard', { useCookie: authenticatedCookie })).status, 401);
});

test('login requires CSRF token and rate limits repeated attempts', async (t) => {
  const client = await setup(t, { loginLimit: 2 });
  assert.equal((await client.request('/login', { method: 'POST', body: { username: 'alex', password } })).status, 403);
  assert.equal((await client.login({ username: 'alex', password: 'wrong' })).status, 401);
  assert.equal((await client.login()).status, 429);
});

test('revoked membership invalidates existing session, including session API', async (t) => {
  const client = await setup(t);
  await client.login();
  const data = fixture(); data.memberships = [];
  client.revoke(data);
  assert.equal((await client.session()).result.status, 403);
  assert.equal((await client.request('/api/dashboard')).status, 401);
});

test('membership changes and role conflicts take effect on the next protected request', async (t) => {
  const client = await setup(t, { data: fixture('Volunteer', [1, 2]) });
  await client.login();
  client.revoke(fixture('Volunteer', [1]));
  assert.equal((await client.request('/api/dashboard?libraryId=2')).status, 403);
  const data = fixture('Volunteer'); data.roles.push({ role: 'Admin', role_id: 30 });
  client.revoke(data);
  assert.equal((await client.request('/dashboard/volunteer')).status, 403);
});

test('database failure is sanitized and does not authenticate', async (t) => {
  const client = await setup(t, { databaseFailure: true });
  const response = await client.login();
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'The application is temporarily unavailable. Please try again later.' });
  assert.equal((await client.request('/api/dashboard')).status, 401);
});

test('reusable record policy denies missing, cross-library, wrong-owner and unapproved records', () => {
  const identity = resolveIdentity(fixture('Volunteer', [1, 2]));
  assert.throws(() => authorizeLibrary(identity, { library_id: 1 }), /Access denied/);
  assert.throws(() => authorizeRecord(identity, null), /not found/);
  const record = { library_id: 2, owner_person_id: 10, status: 'Approved' };
  assert.equal(authorizeRecord(identity, record, { ownerOnly: true, approvedOnly: true }), record);
  assert.throws(() => authorizeRecord(identity, { ...record, owner_person_id: 11 }, { ownerOnly: true }), /Access denied/);
  assert.throws(() => authorizeRecord(identity, { ...record, status: 'Pending' }, { approvedOnly: true }), /not approved/);
  assert.throws(() => authorizeRecord(identity, { ...record, library_id: 3 }, { ownerOnly: true }), /Access denied/);
  const user = resolveIdentity(fixture('Library User'));
  assert.throws(() => authorizeRecord(user, { library_id: 2, status: 'Approved' }, { approvedOnly: true }), /Access denied/);
  assert.throws(() => authorizeRecord(user, { library_id: 1, status: 'Rejected' }, { approvedOnly: true }), /not approved/);
});

test('browser-supplied person, role and library claims cannot override the database identity', async (t) => {
  const client = await setup(t, { data: fixture('Volunteer', [1]) });
  assert.equal((await client.login({ username: 'alex', password, role: 'Admin', personId: 999, libraryId: 2 })).status, 200);
  const { json } = await client.session();
  assert.equal(json.user.role, 'Volunteer');
  assert.equal(json.user.person_id, 10);
  assert.deepEqual(json.user.libraries, [library(1)]);
  assert.equal((await client.request('/dashboard/admin')).status, 403);
  assert.equal((await client.request('/api/dashboard?libraryId=2')).status, 403);
});

for (const role of ['Operator', 'Volunteer', 'Library User']) {
  test(`${role}: no library membership denies login`, async (t) => {
    const client = await setup(t, { data: fixture(role, []) });
    const result = await client.login();
    assert.equal(result.status, 403);
    assert.match((await result.json()).error, /no valid library assignment/);
    assert.equal((await client.request('/api/dashboard')).status, 401);
  });
}

test('tampered session cookie cannot establish identity', async (t) => {
  const client = await setup(t);
  await client.login();
  const value = client.cookie;
  const tampered = value.slice(0, -1) + (value.endsWith('a') ? 'b' : 'a');
  assert.equal((await client.request('/api/dashboard', { useCookie: tampered })).status, 401);
});

test('startup refuses missing or short session secrets', () => {
  assert.throws(() => createApp({ sessionSecret: '' }), /SESSION_SECRET/);
  assert.throws(() => createApp({ sessionSecret: 'short' }), /SESSION_SECRET/);
});
