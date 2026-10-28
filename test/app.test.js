const { test } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const { createApp } = require('../backend/app');

async function serve(t, options) {
  const server = createApp({ sessionSecret: 'test-only-secret-at-least-32-characters', ...options }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

test('homepage and stylesheet are served without a database connection', async (t) => {
  const base = await serve(t, { readDatabaseName: () => { throw new Error('must not connect'); } });
  const response = await fetch(base);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<h1>Share knowledge\.<br><span>Grow together\.<\/span><\/h1>/);
  assert.equal((await fetch(`${base}/styles.css`)).status, 200);
});

test('database endpoint returns the database reported by the connection', async (t) => {
  const base = await serve(t, { readDatabaseName: async () => 'TIMETOCREDITDB' });
  const response = await fetch(`${base}/test-db`);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await response.json(), { databaseName: 'TIMETOCREDITDB' });
});

test('database failure returns 503 without exposing driver details', async (t) => {
  const base = await serve(t, {
    readDatabaseName: async () => { throw new Error('private driver detail'); },
    logger: { error() {} },
  });
  const response = await fetch(`${base}/test-db`);
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: 'Database unavailable. Check local SQL Server configuration and server logs.' });
});
