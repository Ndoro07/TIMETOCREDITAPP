const { test } = require('node:test');
const assert = require('node:assert/strict');
const { sessionScope } = require('../backend/admin/session-scope');
const { createAdminRepository } = require('../backend/admin/repository');
const { SCHEMA_QUERY } = require('../backend/database/schema');

function metadata() {
  const columns = [];
  for (const [table, names] of Object.entries({ Online_sessions: ['session_id','session_date','start_time','end_time','platform','session_title','status_id'], Sessions_meetings: ['meeting_session','service_link'], Services: ['service_id','vlid'] })) {
    for (const column_name of names) columns.push({ schema_name: 'dbo', table_name: table, column_name });
  }
  const fk = (name, source_table, source_column, target_table, target_column) => ({ constraint_name: name, source_schema: 'dbo', source_table, source_column, target_schema: 'dbo', target_table, target_column, column_ordinal: 1, is_disabled: false, is_not_trusted: false });
  return { context: { can_view_definition: 1 }, columns, foreignKeys: [fk('session_fk','Sessions_meetings','meeting_session','Online_sessions','session_id'), fk('service_fk','Sessions_meetings','service_link','Services','service_id')] };
}
test('session scoping discovers actual link columns instead of assuming names', () => {
  const plan = sessionScope(metadata());
  assert.equal(plan.available, true);
  assert.deepEqual(plan.path, ['Online_sessions','Sessions_meetings','Services']);
  assert.match(plan.from, /link1\.\[meeting_session\]=os\.\[session_id\]|os\.\[session_id\]=link1\.\[meeting_session\]/);
  assert.match(plan.from, /link1\.\[service_link\]=link2\.\[service_id\]/);
  assert.equal(plan.predicate, 'scope_vl.library_id=@libraryId');
});
for (const [label, mutate] of [
  ['missing link table', (m) => { m.columns = m.columns.filter((c) => c.table_name !== 'Sessions_meetings'); }],
  ['missing relationship', (m) => { m.foreignKeys = []; }],
  ['untrusted relationship', (m) => { m.foreignKeys[0].is_not_trusted = true; }],
  ['disabled relationship', (m) => { m.foreignKeys[0].is_disabled = true; }],
  ['missing column', (m) => { m.columns = m.columns.filter((c) => c.column_name !== 'start_time'); }],
  ['partial visibility', (m) => { m.context.can_view_definition = 0; }],
  ['ambiguous relationships', (m) => { m.foreignKeys.push({ ...m.foreignKeys[1], constraint_name: 'second_service_fk' }); }],
]) {
  test(`session reporting fails closed for ${label}`, () => {
    const m = metadata(); mutate(m); const plan = sessionScope(m);
    assert.equal(plan.available, false); assert.equal(plan.from, undefined); assert(plan.reason);
  });
}
test('scoped list SQL keeps injected values out of query text and all library rows behind predicates', async () => {
  const calls = [];
  const repo = createAdminRepository({ query: async (text, params) => { calls.push({ text, params }); return [[{ total: 0 }], []]; }, inspect: async () => metadata() });
  for (const resource of ['users','services','requests','balances','transactions']) {
    await repo.list(resource, 7, { page: 2, pageSize: 20, search: "'; DELETE FROM Persons; --", id: resource === 'balances' ? undefined : 99 });
    const { text, params } = calls.at(-1);
    assert.equal(params.libraryId, 7); assert.equal(params.offset, 20);
    assert(!text.includes(params.search)); assert.match(text, /library_id=@libraryId/);
    assert.match(text, /OFFSET @offset/); assert.equal(params.search, "'; DELETE FROM Persons; --");
    if (resource !== 'balances') assert.match(text, /id=@id/);
  }
});
test('session count remains unknown when the schema cannot establish a library relationship', async () => {
  const calls = [];
  const repo = createAdminRepository({ query: async (text, params) => { calls.push({ text, params }); return [[{ library_users: 3 }], []]; }, inspect: async () => { throw new Error('unavailable'); } });
  const result = await repo.dashboard(4);
  assert.equal(result.counts.library_users, 3); assert.equal(result.counts.online_sessions, null);
  assert.equal(result.sessionAvailability.available, false); assert.equal(calls.length, 1);
});
test('schema export inspects metadata, never user records or write statements', () => {
  assert.match(SCHEMA_QUERY, /sys\.foreign_key_columns/); assert.match(SCHEMA_QUERY, /is_identity/);
  assert.match(SCHEMA_QUERY, /sys\.check_constraints/); assert.match(SCHEMA_QUERY, /sys\.indexes/);
  assert.match(SCHEMA_QUERY, /sys\.identity_columns/);assert.match(SCHEMA_QUERY,/dc\.definition AS default_definition/);
  assert.match(SCHEMA_QUERY, /DATABASEPROPERTYEX\(DB_NAME\(\),N'Collation'\)/);
  assert.match(SCHEMA_QUERY, /VIEW DEFINITION/); assert(!/\b(INSERT|UPDATE|DELETE|ALTER|CREATE|DROP|MERGE|TRUNCATE)\b/i.test(SCHEMA_QUERY));
  assert(!/FROM\s+(Persons|Libraries|Transactions)\b/i.test(SCHEMA_QUERY));
});

test('metadata export omits SQL definitions and cannot select password values or application rows', async () => {
  const { inspectSchema } = require('../backend/database/schema');
  const inspected = await inspectSchema(async (action) => action({ request: () => ({ query: async (query) => {
    assert(!/OBJECT_DEFINITION/.test(query));
    return { recordsets: [[{ table_name: 'Persons', column_name: 'password', type_name: 'varchar', max_length: 255,default_definition:"(N'PRIVATE DEFAULT')",identity_seed:'1',identity_increment:'1' }], [], [], [], [], [{ database_name: 'TIMETOCREDITDB',database_collation:'SQL_Latin1_General_CP1_CI_AS', can_view_definition: 1 }]] };
  } }) }));
  assert.equal(inspected.metadata_only, true); assert.equal(inspected.sql_definitions_omitted, true);
  assert.equal(inspected.metadata_format_version,2);assert.equal(inspected.definition_hash_version,2);
  assert.match(inspected.columns[0].default_definition_hash,/^[0-9a-f]{64}$/);assert(!Object.hasOwn(inspected.columns[0],'default_definition'));
  assert.equal(inspected.columns[0].identity_seed,'1');assert.equal(inspected.columns[0].identity_increment,'1');
  assert.equal(inspected.context.database_collation,'SQL_Latin1_General_CP1_CI_AS');assert(!JSON.stringify(inspected).includes('PRIVATE DEFAULT'));
  assert(!Object.hasOwn(inspected, 'persons')); assert(!Object.hasOwn(inspected.columns[0], 'password'));
});

test('schema file export refuses other databases and preserves existing local files', async (t) => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { exportReport } = require('../scripts/inspect-db');
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'schema-export-test-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const output = path.join(directory, 'schema-report.json');
  await assert.rejects(exportReport(output, async () => ({ context: { database_name: 'OtherDB' } })), /Unsafe or incomplete/);
  assert(!fs.existsSync(output));
  const report = { metadata_only: true, sql_definitions_omitted: true,metadata_format_version:2,definition_hash_version:2,exported_at:'2030-01-01T00:00:00.000Z',context: { database_name: 'TIMETOCREDITDB',database_collation:'SQL_Latin1_General_CP1_CI_AS',can_view_definition:1 }, columns: [],indexes:[],foreignKeys:[],checks:[],triggers:[] };
  await exportReport(output, async () => report);
  assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), report);
  await assert.rejects(exportReport(output, async () => report), /EEXIST/);
  assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), report);
  for(const unsafe of [{...report,persons:[{password:'PRIVATE'}]},{...report,columns:[{default_definition:"('PRIVATE')"}]}]){
    const next=path.join(directory,'unsafe-'+Math.random()+'.json');await assert.rejects(exportReport(next,async()=>unsafe),/Unsafe|Raw/);assert(!fs.existsSync(next));
  }
});
