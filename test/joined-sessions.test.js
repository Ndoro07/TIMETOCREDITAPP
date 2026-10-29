'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const {
  createJoinedSessionHistory,
  JOINED_SOURCE
} = require('../backend/library-user/joined-sessions');
const {
  extended,
  backupFreeExtended
} = require('../backend/database/contracts/attendance-extension');

// The same reviewed metadata admitted by the real app's Phase 8 checks.
function report(contract = backupFreeExtended) {
  return {
    ...structuredClone(contract),
    context: {
      database_name: 'TIMETOCREDITDB',
      database_collation: contract.database_collation,
      can_view_definition: 1
    }
  };
}

const presentRow = {
  id: 42,
  session_id: 8,
  session_title: 'Library coding group',
  service_name: 'Java programming',
  volunteer: 'Example Tutor',
  library_name: 'East London Central Library',
  library_id: 3,
  session_date: '2026-10-28',
  start_time: '14:00',
  end_time: '15:00',
  platform: 'Google Meet',
  status_name: 'Online Session Completed',
  attendance_status: 'Present',
  confirmed_at_utc: '2026-10-28T13:12:00Z'
};

test('Only reviewed attendance schema permits a joined-session read', async () => {
  for (const contract of [extended, backupFreeExtended]) {
    let calls = 0;
    const service = createJoinedSessionHistory({
      inspect: async () => report(contract),
      query: async (_statement, _parameters, options) => {
        calls++;
        assert.deepEqual(options, {
          requiredStage: 'desktop-participants-v1',
          serializable: true
        });
        return [[{ total: 1 }], [presentRow]];
      }
    });

    const result = await service.list(10, 3, { page: 1, pageSize: 20 });
    assert.equal(result.available, true);
    assert.equal(result.scope, 'confirmed-attendance');
    assert.deepEqual(result.rows, [presentRow]);
    assert.equal(calls, 1);
  }

  for (const changed of [
    { ...report(), context: { ...report().context, can_view_definition: 0 } },
    { ...report(), columns: report().columns.slice(1) },
    { ...report(), columns: report().columns.map(col => col.table_name ===
      'Session_attendance' && col.column_name === 'attended'
      ? { ...col, type_name: 'int' }
      : col) }
  ]) {
    let called = false;
    const service = createJoinedSessionHistory({
      inspect: async () => changed,
      query: async () => { called = true; throw Error('Must not read SQL'); }
    });
    const result = await service.list(10, 3);
    assert.equal(result.available, false);
    assert.equal(result.total, null);
    assert.deepEqual(result.rows, []);
    assert.equal(called, false);
  }
});

test('joined-session SQL requires confirmed Present, owned session and matching librarian', async () => {
  assert.match(JOINED_SOURCE, /dbo\.Session_attendance/);
  assert.match(JOINED_SOURCE, /attendance\.attended\s*=\s*1/);
  assert.match(JOINED_SOURCE, /learner\.user_person_id\s*=\s*@personId/);
  assert.match(JOINED_SOURCE, /confirming_librarian\.library_id\s*=\s*learner\.library_id/);
  assert.match(JOINED_SOURCE, /status_name|session_status/);
  assert.doesNotMatch(JOINED_SOURCE, /meeting_link|joined_at|participation_note/i);

  const seen = [];
  const service = createJoinedSessionHistory({
    inspect: async () => report(),
    query: async (statement, params, options) => {
      seen.push({ statement, params, options });
      return [[{ total: 0 }], []];
    }
  });
  const result = await service.list(10, 3, {
    page: 2, pageSize: 5, id: 42, search: 'java'
  });
  assert.equal(result.total, 0);
  assert.deepEqual(result.rows, []);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].params, {
    personId: 10,
    libraryId: 3,
    role: 'Library User',
    search: 'java',
    offset: 5,
    pageSize: 5,
    id: 42
  });
  assert.match(seen[0].statement, /@libraryId/);
  assert.match(seen[0].statement, /@personId/);
  assert.match(seen[0].statement, /id=@id/);
  assert.match(seen[0].statement, /OFFSET @offset ROWS FETCH NEXT @pageSize ROWS ONLY/);
  assert.doesNotMatch(seen[0].statement, /\bINSERT\b|\bUPDATE\b|\bDELETE\b/);
});

test('joined-session reader does not accept forged person or library identifiers', async () => {
  const service = createJoinedSessionHistory({
    inspect: async () => { throw Error('Not needed'); }
  });
  for (const [person, library] of [
    [0, 1], [-1, 1], [2, 0], [2, -3], ['someone', 1]
  ]) {
    await assert.rejects(
      service.list(person, library),
      error => error.status === 403
    );
  }
});

test('schema mismatch returns unavailable, not misleading zero attendance', async () => {
  const service = createJoinedSessionHistory({
    inspect: async () => { throw Error('SQL metadata unavailable'); },
    query: async () => assert.fail('Unverified attendance must never be queried')
  });
  const result = await service.list(10, null);
  assert.equal(result.available, false);
  assert.match(result.reason, /reviewed attendance database structure/);
});
